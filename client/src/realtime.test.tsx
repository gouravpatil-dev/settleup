import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, screen, waitFor, fireEvent } from "@testing-library/react";
import { mockApi, alice, bob, group, member } from "./test/mockApi";
import { renderAt } from "./test/renderAt";
import { fakeSockets, latestSocket } from "./test/fakeSocket";
import { GROUP_EVENT, socketUrl } from "./services/realtime";
import { describeActivity, lostAccess } from "./utils/activity";
import type { GroupActivityEvent } from "./types";

beforeEach(() => {
  vi.unstubAllGlobals();
  fakeSockets.length = 0;
});

let seq = 0;
function event(overrides: Partial<GroupActivityEvent> = {}): GroupActivityEvent {
  return {
    id: `ev-${++seq}`,
    type: "expense.created",
    groupId: group.id,
    groupName: group.name,
    actor: { id: alice.id, name: "Alice Rao" },
    at: "2026-12-21T10:00:00.000Z",
    expense: { id: "e-new", description: "Dinner", amount: 120000, currency: "INR" },
    ...overrides,
  };
}

const expense = (id: string, description: string) => ({
  id,
  groupId: group.id,
  description,
  amount: 120000,
  currency: "INR",
  paidBy: alice.id,
  splitType: "equal",
  date: "2026-12-01",
  category: null,
  notes: null,
  createdAt: "2026-12-01",
  updatedAt: "2026-12-01",
  participants: [],
});

/** Bob is signed in and looking at Goa trip; the expense list can change under him. */
function setupGroupPage() {
  const state = { expenses: [] as ReturnType<typeof expense>[] };
  const fetchMock = mockApi({
    "/auth/me": { body: { user: bob } },
    "POST /auth/logout": { status: 204 },
    "/groups": { body: { groups: [group] } },
    "/groups/g1": { body: { group } },
    "/groups/g1/members": { body: { members: [member(alice, "owner"), member(bob)] } },
    "/groups/g1/expenses": () => ({ body: { expenses: state.expenses } }),
    "/groups/g1/balances": { body: { balances: [] } },
  });
  const expenseFetches = () =>
    fetchMock.mock.calls.filter(
      ([url, init]) => String(url).endsWith("/groups/g1/expenses") && !init?.method
    ).length;
  return { fetchMock, state, expenseFetches };
}

async function openGroupPageLive() {
  const ctx = setupGroupPage();
  renderAt("/groups/g1");
  await screen.findByRole("heading", { name: "Goa trip" });
  const socket = latestSocket();
  act(() => socket.serverConnect());
  return { ...ctx, socket };
}

describe("describeActivity", () => {
  it("describes an expense from the reader's point of view", () => {
    expect(describeActivity(event(), bob.id)).toBe("Alice Rao added “Dinner” (₹1,200.00) in Goa trip");
  });

  it("describes recorded and undone payments with both names", () => {
    const settlement = { id: "s1", fromName: "Bob Shah", toName: "Alice Rao", amount: 50000 };
    expect(describeActivity(event({ type: "settlement.recorded", settlement }), bob.id)).toBe(
      "Alice Rao recorded Bob Shah paying Alice Rao ₹500.00 in Goa trip"
    );
    expect(describeActivity(event({ type: "settlement.deleted", settlement }), bob.id)).toBe(
      "Alice Rao undid Bob Shah’s ₹500.00 payment to Alice Rao in Goa trip"
    );
  });

  it("says 'you' when the reader is the member added or removed", () => {
    const me = { userId: bob.id, name: "Bob Shah" };
    expect(describeActivity(event({ type: "member.added", member: me }), bob.id)).toBe(
      "Alice Rao added you to Goa trip"
    );
    expect(describeActivity(event({ type: "member.removed", member: me }), bob.id)).toBe(
      "Alice Rao removed you from Goa trip"
    );
    expect(describeActivity(event({ type: "member.removed", member: me }), alice.id)).toBe(
      "Alice Rao removed Bob Shah from Goa trip"
    );
  });

  it("covers renames and deletes", () => {
    expect(describeActivity(event({ type: "group.renamed", groupName: "Goa 2027" }), bob.id)).toBe(
      "Alice Rao renamed a group to Goa 2027"
    );
    expect(describeActivity(event({ type: "group.deleted" }), bob.id)).toBe("Alice Rao deleted Goa trip");
  });

  it("knows when the reader has lost access", () => {
    expect(lostAccess(event({ type: "group.deleted" }), bob.id)).toBe(true);
    expect(lostAccess(event({ type: "member.removed", member: { userId: bob.id, name: "B" } }), bob.id)).toBe(true);
    expect(lostAccess(event({ type: "member.removed", member: { userId: "other", name: "C" } }), bob.id)).toBe(false);
    expect(lostAccess(event(), bob.id)).toBe(false);
  });
});

describe("socketUrl", () => {
  it("connects to the API server's root, not /api", () => {
    expect(socketUrl("http://localhost:4000/api")).toBe("http://localhost:4000");
    expect(socketUrl("https://settleup.example.com/api/")).toBe("https://settleup.example.com");
  });
});

describe("live updates", () => {
  it("doesn't open a connection for a logged-out visitor", async () => {
    mockApi({ "/auth/me": { status: 401, body: { error: { message: "Not authenticated" } } } });
    renderAt("/algorithm");
    await screen.findByRole("link", { name: "Log in" });
    expect(fakeSockets).toHaveLength(0);
  });

  it("connects after login and shows a Live badge", async () => {
    const { socket } = await openGroupPageLive();
    expect(socket.connectCalls).toBe(1);
    expect(await screen.findByText("Live")).toBeInTheDocument();
  });

  it("shows another member's expense without a reload, with a toast", async () => {
    const { socket, state } = await openGroupPageLive();
    state.expenses = [expense("e-new", "Dinner")];

    act(() => socket.serverEmit(GROUP_EVENT, event()));

    expect(await screen.findByText("Alice Rao added “Dinner” (₹1,200.00) in Goa trip")).toBeInTheDocument();
    expect(await screen.findByText("Dinner")).toBeInTheDocument();
  });

  it("refreshes but doesn't toast for my own changes (made in another tab)", async () => {
    const { socket, expenseFetches } = await openGroupPageLive();
    const before = expenseFetches();
    act(() => socket.serverEmit(GROUP_EVENT, event({ actor: { id: bob.id, name: "Bob Shah" } })));
    await waitFor(() => expect(expenseFetches()).toBe(before + 1));
    expect(screen.queryByText(/added “Dinner”/)).not.toBeInTheDocument();
  });

  it("ignores events for other groups on a group page", async () => {
    const { socket, expenseFetches } = await openGroupPageLive();
    const before = expenseFetches();
    act(() => socket.serverEmit(GROUP_EVENT, event({ groupId: "g2", groupName: "Flat" })));
    await new Promise((r) => setTimeout(r, 450));
    expect(expenseFetches()).toBe(before);
  });

  it("coalesces a burst of events into one refetch", async () => {
    const { socket, expenseFetches } = await openGroupPageLive();
    const before = expenseFetches();
    act(() => {
      socket.serverEmit(GROUP_EVENT, event());
      socket.serverEmit(GROUP_EVENT, event());
      socket.serverEmit(GROUP_EVENT, event());
    });
    await waitFor(() => expect(expenseFetches()).toBe(before + 1));
    await new Promise((r) => setTimeout(r, 450));
    expect(expenseFetches()).toBe(before + 1);
  });

  it("shows a duplicate delivery only once", async () => {
    const { socket } = await openGroupPageLive();
    const e = event();
    act(() => {
      socket.serverEmit(GROUP_EVENT, e);
      socket.serverEmit(GROUP_EVENT, e);
    });
    expect(await screen.findAllByText(/Alice Rao added “Dinner”/)).toHaveLength(1);
  });

  it("sends me to my groups if I'm removed from the group I'm looking at", async () => {
    const { socket } = await openGroupPageLive();
    act(() =>
      socket.serverEmit(
        GROUP_EVENT,
        event({ type: "member.removed", member: { userId: bob.id, name: "Bob Shah" } })
      )
    );
    expect(await screen.findByText("Alice Rao removed you from Goa trip")).toBeInTheDocument();
    await waitFor(() => expect(window.location.pathname).toBe("/groups"));
  });

  it("stays put when someone else is removed", async () => {
    const { socket } = await openGroupPageLive();
    act(() =>
      socket.serverEmit(
        GROUP_EVENT,
        event({ type: "member.removed", member: { userId: "u-carol", name: "Carol" } })
      )
    );
    await screen.findByText("Alice Rao removed Carol from Goa trip");
    expect(window.location.pathname).toBe("/groups/g1");
  });

  it("shows Reconnecting… on a drop and catches up when the connection is back", async () => {
    const { socket, expenseFetches } = await openGroupPageLive();
    act(() => socket.drop());
    expect(await screen.findByText("Reconnecting…")).toBeInTheDocument();

    const before = expenseFetches();
    act(() => socket.serverConnect());
    expect(await screen.findByText("Live")).toBeInTheDocument();
    await waitFor(() => expect(expenseFetches()).toBe(before + 1));
  });

  it("hides the badge if the server ends the session's connection", async () => {
    const { socket } = await openGroupPageLive();
    await screen.findByText("Live");
    act(() => socket.kick());
    await waitFor(() => expect(screen.queryByText("Live")).not.toBeInTheDocument());
    expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument();
  });

  it("refreshes the dashboard when anything changes in any of my groups", async () => {
    const { fetchMock } = setupGroupPage();
    renderAt("/");
    await screen.findByText(/Hi, Bob/);
    const socket = latestSocket();
    act(() => socket.serverConnect());
    const groupListFetches = () =>
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/api/groups")).length;
    const before = groupListFetches();
    act(() => socket.serverEmit(GROUP_EVENT, event({ groupId: "g2", groupName: "Flat" })));
    await waitFor(() => expect(groupListFetches()).toBe(before + 1));
  });

  it("closes the connection on logout", async () => {
    const { socket } = await openGroupPageLive();
    fireEvent.click(screen.getByRole("button", { name: "Log out" }));
    await waitFor(() => expect(socket.disconnectCalls).toBe(1));
  });
});
