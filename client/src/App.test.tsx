import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { mockApi, alice, group } from "./test/mockApi";
import { renderAt } from "./test/renderAt";

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe("App routing", () => {
  it("redirects an unauthenticated visitor to the login page", async () => {
    mockApi({ "/auth/me": { status: 401, body: { error: { message: "Not authenticated" } } } });
    renderAt("/");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("shows the Dashboard for an authenticated user", async () => {
    mockApi({
      "/auth/me": { body: { user: alice } },
      "/groups": { body: { groups: [] } },
    });
    renderAt("/");
    expect(await screen.findByRole("heading", { name: /Hi, Alice/ })).toBeInTheDocument();
    expect(await screen.findByText("You're not in any groups yet")).toBeInTheDocument();
    expect(screen.getAllByText("SettleUp").length).toBeGreaterThan(0);
  });

  it("sends an already logged-in user away from /login (regression)", async () => {
    mockApi({
      "/auth/me": { body: { user: alice } },
      "/groups": { body: { groups: [] } },
    });
    renderAt("/login");
    expect(await screen.findByRole("heading", { name: /Hi, Alice/ })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Welcome back" })).not.toBeInTheDocument();
  });

  it("shows the user's balance in each group on the Dashboard", async () => {
    mockApi({
      "/auth/me": { body: { user: alice } },
      "/groups": { body: { groups: [group] } },
      "/groups/g1/balances": {
        body: { balances: [{ userId: alice.id, balance: -25050, name: alice.name, email: alice.email }] },
      },
    });
    renderAt("/");
    expect(await screen.findByText("Goa trip")).toBeInTheDocument();
    expect(screen.getByText(/You owe ₹250\.50/)).toBeInTheDocument();
  });

  it("lets anyone open the algorithm demo without logging in", async () => {
    mockApi({ "/auth/me": { status: 401, body: { error: { message: "Not authenticated" } } } });
    renderAt("/algorithm");
    expect(
      await screen.findByRole("heading", { name: /Settlement algorithm, step by step/ })
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("link", { name: "Log in" })).toBeInTheDocument());
  });

  it("shows a friendly not-found page for unknown URLs", async () => {
    mockApi({ "/auth/me": { body: { user: alice } } });
    renderAt("/no/such/page");
    expect(await screen.findByText("Page not found")).toBeInTheDocument();
  });
});
