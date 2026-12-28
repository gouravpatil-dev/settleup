import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { alice, bob, bodyOf, group, initOf, member, mockApi } from "../test/mockApi";
import { fakeSockets, latestSocket } from "../test/fakeSocket";
import { renderAt } from "../test/renderAt";
import { describeActivity } from "../utils/activity";

const loggedOut = { status: 401, body: { error: { message: "Not authenticated" } } };
const preview = {
  body: {
    invite: { groupName: "Goa trip", invitedBy: "Alice Rao", memberCount: 2, expiresAt: "2026-12-30T10:00:00.000Z" },
  },
};
const groupPage = {
  "/groups/g1": { body: { group } },
  "/groups/g1/members": { body: { members: [member(alice, "owner"), member(bob)] } },
  "/groups/g1/expenses": { body: { expenses: [] } },
  "/groups/g1/balances": { body: { balances: [] } },
};

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe("opening an invite link", () => {
  it("shows the group, and brings a new person back to it after signing up", async () => {
    const fetchMock = mockApi({
      ...groupPage,
      "/auth/me": loggedOut,
      "/invites/tok": preview,
      "POST /auth/register": { status: 201, body: { user: bob } },
      "POST /invites/tok/accept": { body: { group, joined: true } },
    });
    renderAt("/join/tok");
    expect(await screen.findByRole("heading", { name: "Join Goa trip" })).toBeInTheDocument();
    expect(screen.getByText(/Alice Rao invited you/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Join group" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Sign up to join" }));
    // Going via the login page and back must not lose the invite.
    fireEvent.click(screen.getByRole("link", { name: "Log in" }));
    fireEvent.click(screen.getByRole("link", { name: "Sign up" }));
    fill("Name", "Bob Shah");
    fill("Email", bob.email);
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "long-enough" } });
    click("Create account");

    fireEvent.click(await screen.findByRole("button", { name: "Join group" }));
    expect(await screen.findByText("You joined Goa trip")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/groups/g1");
    expect(initOf(fetchMock, "POST", "/invites/tok/accept")).toBeDefined();
  });

  it("just opens the group for someone who's already in it", async () => {
    mockApi({
      ...groupPage,
      "/auth/me": { body: { user: bob } },
      "/invites/tok": preview,
      "POST /invites/tok/accept": { body: { group, joined: false } },
    });
    renderAt("/join/tok");
    fireEvent.click(await screen.findByRole("button", { name: "Join group" }));
    expect(await screen.findByText("You're already in Goa trip")).toBeInTheDocument();
  });

  it("says so when the link no longer works", async () => {
    const message = "This invite link has expired or been turned off. Ask for a new one.";
    mockApi({ "/auth/me": loggedOut, "/invites/old": { status: 404, body: { error: { message } } } });
    renderAt("/join/old");
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sign up to join" })).not.toBeInTheDocument();
  });

  it("words the live notification", () => {
    expect(
      describeActivity(
        {
          id: "x",
          type: "member.joined",
          groupId: "g1",
          groupName: "Goa trip",
          actor: { id: bob.id, name: "Bob Shah" },
          at: "",
        },
        alice.id
      )
    ).toBe("Bob Shah joined Goa trip with the invite link");
  });
});

describe("the owner's invite link", () => {
  function setup(user = alice) {
    let token: string | null = null;
    const fetchMock = mockApi({
      ...groupPage,
      "/auth/me": { body: { user } },
      "/groups/g1/invite": () => ({
        body: { invite: token && { token, expiresAt: "2026-12-30T10:00:00.000Z" } },
      }),
      "POST /groups/g1/invite": () => {
        token = token ? "second" : "first";
        return { status: 201, body: { invite: { token, expiresAt: "2026-12-30T10:00:00.000Z" } } };
      },
      "DELETE /groups/g1/invite": () => {
        token = null;
        return { status: 204 };
      },
      "DELETE /groups/g1/members/u-bob": () => {
        token = null; // as the server does
        return { status: 204 };
      },
    });
    renderAt("/groups/g1");
    return fetchMock;
  }

  it("can be created, copied, replaced and turned off", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Create invite link" }));
    const input = await screen.findByLabelText("Invite link");
    expect(input).toHaveValue(`${window.location.origin}/join/first`);
    expect(screen.getByText(/can join until 30 Dec 2026/)).toBeInTheDocument();

    click("Copy");
    expect(await screen.findByText("Invite link copied")).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/join/first`);

    click("Make a new link");
    const buttons = await screen.findAllByRole("button", { name: "Make a new link" });
    fireEvent.click(buttons[buttons.length - 1]); // the one in the dialog
    await waitFor(() => expect(input).toHaveValue(`${window.location.origin}/join/second`));

    click("Turn off");
    expect(await screen.findByRole("button", { name: "Create invite link" })).toBeInTheDocument();
  });

  it("disappears when someone is removed, since the server turns it off", async () => {
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Create invite link" }));
    await screen.findByLabelText("Invite link");
    click("Remove Bob Shah");
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    expect(await screen.findByRole("button", { name: "Create invite link" })).toBeInTheDocument();
  });

  it("isn't shown or requested for other members", async () => {
    const fetchMock = setup(bob);
    await screen.findByRole("heading", { name: "Members" });
    expect(screen.queryByText("Invite link")).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/invite"))).toBe(false);
  });
});

describe("forgotten password", () => {
  it("carries the email over from login and confirms without saying if it exists", async () => {
    const fetchMock = mockApi({
      "/auth/me": loggedOut,
      "POST /auth/forgot-password": { status: 202, body: { delivery: "email" } },
    });
    renderAt("/login");
    fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "bob@example.com" } });
    fireEvent.click(screen.getByRole("link", { name: "Forgot your password?" }));
    expect(screen.getByLabelText("Email")).toHaveValue("bob@example.com");
    click("Send reset link");
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
    expect(screen.getByText(/If bob@example.com has an account/)).toBeInTheDocument();
    expect(bodyOf(fetchMock, "POST", "/auth/forgot-password")).toEqual({ email: "bob@example.com" });
  });

  it("points to the terminal in development, and explains when it's switched off", async () => {
    const message = "Password reset isn't available, because email isn't set up on this server.";
    let off = true;
    mockApi({
      "/auth/me": loggedOut,
      "POST /auth/forgot-password": () =>
        off
          ? { status: 503, body: { error: { message } } }
          : { status: 202, body: { delivery: "log" } },
    });
    renderAt("/forgot-password");
    fill("Email", "bob@example.com");
    click("Send reset link");
    expect(await screen.findByText(message)).toBeInTheDocument();
    off = false;
    click("Send reset link");
    expect(await screen.findByRole("heading", { name: "Check the server's terminal" })).toBeInTheDocument();
  });
});

describe("choosing a new password", () => {
  const submit = (password: string) => {
    fireEvent.change(screen.getByLabelText(/^New password/), { target: { value: password } });
    click("Change password");
  };

  it("sends the token from the link, logs in, and reconnects live updates", async () => {
    const fetchMock = mockApi({
      "/auth/me": { body: { user: bob } },
      "/groups": { body: { groups: [] } },
      "POST /auth/reset-password": { body: { user: bob } },
    });
    const before = fakeSockets.length;
    renderAt("/reset-password#token=abc_-1");
    // Already logged in as Bob in this browser: the reset ends that session.
    await waitFor(() => expect(fakeSockets.length).toBe(before + 1));
    act(() => latestSocket().serverConnect());
    submit("brand-new-password");
    expect(await screen.findByRole("heading", { name: /Hi, Bob/ })).toBeInTheDocument();
    expect(bodyOf(fetchMock, "POST", "/auth/reset-password")).toEqual({
      token: "abc_-1",
      password: "brand-new-password",
    });
    expect(fakeSockets.length).toBe(before + 2);
    expect(latestSocket().connectCalls).toBe(1);
  });

  it("offers a new link when this one is used up or incomplete", async () => {
    mockApi({
      "/auth/me": loggedOut,
      "POST /auth/reset-password": { status: 410, body: { error: { message: "expired" } } },
    });
    const { unmount } = renderAt("/reset-password#token=old");
    submit("brand-new-password");
    expect(await screen.findByText("It has expired or was already used.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get a new link" })).toHaveAttribute("href", "/forgot-password");
    unmount();
    renderAt("/reset-password");
    expect(screen.getByText(/Part of it is missing/)).toBeInTheDocument();
  });
});
