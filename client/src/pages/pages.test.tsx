import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import { mockApi, bodyOf, alice, bob, carol, group, member } from "../test/mockApi";
import { renderAt } from "../test/renderAt";

beforeEach(() => {
  vi.unstubAllGlobals();
});

const members = [member(alice, "owner"), member(bob), member(carol)];

describe("Login", () => {
  it("shows how long to wait after too many failed attempts", async () => {
    const message = "Too many failed login attempts. Please try again in 15 minutes.";
    mockApi({
      "/auth/me": { status: 401, body: { error: { message: "Not authenticated" } } },
      "POST /auth/login": { status: 429, body: { error: { message } } },
    });
    renderAt("/login");
    fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "a@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log in" })).toBeEnabled();
  });
});

describe("AddExpense", () => {
  function setup() {
    return mockApi({
      "/auth/me": { body: { user: { ...bob } } },
      "/groups/g1/members": { body: { members } },
      "POST /groups/g1/expenses": (init) => ({
        status: 201,
        body: { expense: { id: "e1", ...JSON.parse(String(init?.body)), participants: [] } },
      }),
      "/groups/g1": { body: { group } },
      "/groups/g1/expenses": { body: { expenses: [] } },
      "/groups/g1/balances": { body: { balances: [] } },
    });
  }

  it("defaults the payer to the signed-in user, not the first member (regression)", async () => {
    setup();
    renderAt("/groups/g1/expenses/new");
    const payer = (await screen.findByLabelText("Paid by")) as HTMLSelectElement;
    expect(payer.value).toBe(bob.id);
  });

  it("previews each person's equal share, including leftover paise", async () => {
    setup();
    renderAt("/groups/g1/expenses/new");
    fireEvent.change(await screen.findByPlaceholderText("0.00"), { target: { value: "1000" } });
    expect(screen.getByText("₹333.34")).toBeInTheDocument();
    expect(screen.getAllByText("₹333.33")).toHaveLength(2);
  });

  it("explains what's missing instead of silently disabling the button", async () => {
    setup();
    renderAt("/groups/g1/expenses/new");
    fireEvent.click(await screen.findByRole("button", { name: "Save expense" }));
    expect(await screen.findByText(/Before saving: Add a description · Enter an amount above ₹0/)).toBeInTheDocument();
  });

  it("tracks an exact split live and shows what's left to assign", async () => {
    setup();
    renderAt("/groups/g1/expenses/new");
    fireEvent.change(await screen.findByPlaceholderText("0.00"), { target: { value: "300" } });
    fireEvent.click(screen.getByRole("radio", { name: "Exact" }));
    fireEvent.change(screen.getByLabelText("Alice Rao's amount"), { target: { value: "100" } });
    expect(screen.getByText(/₹200.00 left to assign/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Bob Shah's amount"), { target: { value: "150" } });
    fireEvent.change(screen.getByLabelText("Carol Dsouza's amount"), { target: { value: "50" } });
    expect(screen.getByText(/All ₹300.00 assigned/)).toBeInTheDocument();
  });

  it("pre-fills percentages that add up to 100 when switching to a percent split", async () => {
    setup();
    renderAt("/groups/g1/expenses/new");
    await screen.findByLabelText("Paid by");
    fireEvent.click(screen.getByRole("radio", { name: "Percent" }));
    expect(screen.getByLabelText("Alice Rao's percentage")).toHaveValue(33.34);
    expect(screen.getByText(/100% of 100%/)).toBeInTheDocument();
  });

  it("submits amounts in paise with only the selected people, then returns to the group", async () => {
    const fetchMock = setup();
    renderAt("/groups/g1/expenses/new");
    fireEvent.change(await screen.findByPlaceholderText("e.g. Dinner at Toit"), {
      target: { value: "Dinner" },
    });
    fireEvent.change(screen.getByPlaceholderText("0.00"), { target: { value: "450.50" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Carol Dsouza/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save expense" }));

    await waitFor(() => expect(bodyOf(fetchMock, "POST", "/groups/g1/expenses")).toBeDefined());
    expect(bodyOf(fetchMock, "POST", "/groups/g1/expenses")).toMatchObject({
      description: "Dinner",
      amount: 45050,
      paidBy: bob.id,
      splitType: "equal",
      participants: [{ userId: alice.id }, { userId: bob.id }],
    });
    expect(await screen.findByText(/Added "Dinner"/)).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Goa trip" })).toBeInTheDocument();
  });
});

describe("Balances", () => {
  const balances = [
    { userId: alice.id, balance: 60000, name: alice.name, email: alice.email },
    { userId: bob.id, balance: -60000, name: bob.name, email: bob.email },
  ];
  const plan = [{ from: bob.id, to: alice.id, amount: 60000, fromName: bob.name, toName: alice.name, breaksRule: false }];
  const history = [
    {
      id: "s1",
      groupId: "g1",
      fromUserId: carol.id,
      toUserId: alice.id,
      amount: 10000,
      date: "2026-02-01",
      note: null,
      recordedBy: bob.id,
      createdAt: "2026-02-01",
      fromName: carol.name,
      toName: alice.name,
    },
  ];

  const quality = { method: "greedy", isMinimal: true, greedyTransactionCount: 1, changedByRules: false, unrestrictedTransactionCount: 1 };

  function setup(overrides: Record<string, unknown> = {}) {
    return mockApi({
      "/auth/me": { body: { user: bob } },
      "/groups/g1": { body: { group } },
      "/groups/g1/members": { body: { members } },
      "/groups/g1/balances": { body: { balances } },
      "/groups/g1/settlements/explanation": {
        body: {
          rawObligationCount: 9,
          optimizedTransactionCount: 1,
          netBalances: balances,
          creditors: [balances[0]],
          debtors: [balances[1]],
          groups: [[{ userId: bob.id, name: bob.name }, { userId: alice.id, name: alice.name }]],
          steps: [
            {
              ...plan[0],
              step: 1,
              creditorRemainingBefore: 60000,
              creditorRemainingAfter: 0,
              debtorRemainingBefore: 60000,
              debtorRemainingAfter: 0,
            },
          ],
          ...quality,
          ...overrides,
        },
      },
      "/groups/g1/settlements": { body: { settlements: history } },
      "/groups/g1/payment-rules": { body: { rules: [] } },
      "/groups/g1/settlements/plan": { body: { transactions: plan, ...quality, ...overrides } },
      "POST /groups/g1/settlements": { status: 201, body: { settlement: {} } },
      "DELETE /groups/g1/settlements/s1": { status: 204 },
    });
  }

  it("shows the suggested payments straight away, without an extra click", async () => {
    setup();
    renderAt("/groups/g1/balances");
    expect(
      await screen.findByText("1 payment settles the whole group. That's the fewest possible.")
    ).toBeInTheDocument();
  });

  it("doesn't call a plan the fewest possible when the server couldn't prove it", async () => {
    setup({ isMinimal: false });
    renderAt("/groups/g1/balances");
    expect(await screen.findByText("1 payment settles the whole group.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Why this settlement/ }));
    expect(await screen.findByText(/too large to check every combination/)).toBeInTheDocument();
  });

  it("explains who settles together when the exact plan beats greedy", async () => {
    setup({ method: "exact", optimizedTransactionCount: 4, greedyTransactionCount: 5 });
    renderAt("/groups/g1/balances");
    fireEvent.click(await screen.findByRole("button", { name: /Why this settlement/ }));
    expect(await screen.findByText(/separately takes 4 payments/)).toHaveTextContent(/would take 5\./);
    expect(screen.getByRole("list", { name: "Who settles together" })).toHaveTextContent("Bob Shah, Alice Rao");
    expect(screen.getByText(/No other plan can settle this group in fewer/)).toBeInTheDocument();
  });

  it("refuses to record more than is owed", async () => {
    setup();
    renderAt("/groups/g1/balances");
    fireEvent.click(await screen.findByRole("button", { name: "Mark as paid" }));
    fireEvent.change(screen.getByLabelText("Amount paid"), { target: { value: "700" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(await screen.findByText(/That's more than the ₹600.00 owed/)).toBeInTheDocument();
  });

  it("records a partial payment in paise and confirms it with a toast", async () => {
    const fetchMock = setup();
    renderAt("/groups/g1/balances");
    fireEvent.click(await screen.findByRole("button", { name: "Mark as paid" }));
    fireEvent.change(screen.getByLabelText("Amount paid"), { target: { value: "250" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    expect(await screen.findByText(/Recorded: Bob Shah paid Alice Rao ₹250.00/)).toBeInTheDocument();
    expect(bodyOf(fetchMock, "POST", "/groups/g1/settlements")).toMatchObject({
      fromUserId: bob.id,
      toUserId: alice.id,
      amount: 25000,
    });
  });

  it("asks before undoing a payment, and does nothing on cancel", async () => {
    const fetchMock = setup();
    renderAt("/groups/g1/balances");
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Mark this payment as unpaid?")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Mark as unpaid" }));
    expect(await screen.findByText("Payment removed and balances updated")).toBeInTheDocument();
  });
});

describe("GroupDetails", () => {
  function setup(removeStatus = 204) {
    return mockApi({
      "/auth/me": { body: { user: alice } },
      "/groups/g1": { body: { group } },
      "/groups/g1/members": { body: { members } },
      "/groups/g1/expenses": { body: { expenses: [] } },
      "/groups/g1/balances": {
        body: { balances: [{ userId: alice.id, balance: 0 }, { userId: bob.id, balance: 0 }] },
      },
      [`DELETE /groups/g1/members/${bob.id}`]:
        removeStatus === 204
          ? { status: 204 }
          : {
              status: removeStatus,
              body: {
                error: {
                  message: "This member still has an unsettled balance. Settle up with them before removing them.",
                },
              },
            },
    });
  }

  it("confirms before removing a member", async () => {
    const fetchMock = setup();
    renderAt("/groups/g1");
    fireEvent.click(await screen.findByRole("button", { name: "Remove Bob Shah" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Remove Bob Shah?")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(await screen.findByText("Bob Shah removed")).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(true);
  });

  it("shows the server's reason when a member can't be removed", async () => {
    setup(409);
    renderAt("/groups/g1");
    fireEvent.click(await screen.findByRole("button", { name: "Remove Bob Shah" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove" }));
    expect(await screen.findByText(/still has an unsettled balance/)).toBeInTheDocument();
  });

  it("links to Add expense as a real link, not a button inside a link (regression)", async () => {
    setup();
    renderAt("/groups/g1");
    const link = await screen.findByRole("link", { name: "+ Add expense" });
    expect(link).toHaveAttribute("href", "/groups/g1/expenses/new");
    expect(link.querySelector("button")).toBeNull();
  });
});
