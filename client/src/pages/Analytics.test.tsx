import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, within } from "@testing-library/react";
import { mockApi, alice, bob, group } from "../test/mockApi";
import { renderAt } from "../test/renderAt";

beforeEach(() => {
  vi.unstubAllGlobals();
});

const analytics = {
  currency: "INR",
  totals: {
    totalSpent: 900000,
    expenseCount: 3,
    averageExpense: 300000,
    largestExpense: { id: "e-hotel", description: "Hotel", amount: 600000, date: "2026-09-02" },
    firstExpenseDate: "2026-09-02",
    lastExpenseDate: "2026-11-16",
    totalSettled: 100000,
    settlementCount: 1,
    outstanding: 150000,
  },
  byMonth: [
    { month: "2026-09", total: 600000, count: 1 },
    { month: "2026-10", total: 0, count: 0 },
    { month: "2026-11", total: 300000, count: 2 },
  ],
  byCategory: [
    { category: "Stay", total: 600000, count: 1 },
    { category: "Food", total: 299000, count: 1 },
    { category: "Uncategorized", total: 1000, count: 1 },
  ],
  byMember: [
    {
      userId: alice.id,
      name: alice.name,
      isMember: true,
      paid: 700000,
      share: 450000,
      settledOut: 0,
      settledIn: 100000,
      balance: 150000,
    },
    {
      userId: bob.id,
      name: bob.name,
      isMember: true,
      paid: 200000,
      share: 450000,
      settledOut: 100000,
      settledIn: 0,
      balance: -150000,
    },
    {
      userId: "u-gone",
      name: "Dev Gone",
      isMember: false,
      paid: 0,
      share: 0,
      settledOut: 0,
      settledIn: 0,
      balance: 0,
    },
  ],
};

function setup(body: unknown = { analytics }) {
  return mockApi({
    "/auth/me": { body: { user: { ...bob } } },
    "/groups/g1": { body: { group } },
    "/groups/g1/analytics": { body },
  });
}

describe("Analytics page", () => {
  it("shows the summary tiles with the largest expense linked", async () => {
    setup();
    renderAt("/groups/g1/analytics");
    expect(await screen.findByRole("heading", { name: "Analytics" })).toBeInTheDocument();
    const summary = screen.getByRole("region", { name: "Summary" });
    expect(within(summary).getByText("₹9,000.00")).toBeInTheDocument();
    expect(within(summary).getByText("₹3,000.00")).toBeInTheDocument();
    expect(within(summary).getByText("₹1,500.00")).toBeInTheDocument();
    const largest = within(summary).getByRole("link", { name: /Hotel/ });
    expect(largest).toHaveAttribute("href", "/groups/g1/expenses/e-hotel");
  });

  it("draws one column per month, including empty months, and can switch to a table", async () => {
    setup();
    renderAt("/groups/g1/analytics");
    const cols = await screen.findAllByTestId("month-col");
    expect(cols).toHaveLength(3);
    expect(cols[1].getAttribute("title")).toMatch(/October 2026: ₹0.00 across 0 expenses/);
    expect(screen.getByText(/Busiest month: September 2026/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show as table" }));
    const table = screen.getAllByRole("table")[0];
    expect(within(table).getByText("November 2026")).toBeInTheDocument();
    expect(screen.queryAllByTestId("month-col")).toHaveLength(0);
  });

  it("lists categories with their share of the total, showing tiny shares as <1%", async () => {
    setup();
    renderAt("/groups/g1/analytics");
    const section = (await screen.findByRole("heading", { name: "Spending by category" })).closest(
      "section",
    )!;
    expect(within(section).getByText("Stay")).toBeInTheDocument();
    expect(within(section).getByText("· 67%")).toBeInTheDocument();
    expect(within(section).getByText("· <1%")).toBeInTheDocument();
  });

  it("marks the signed-in user's row and anyone who left the group", async () => {
    setup();
    renderAt("/groups/g1/analytics");
    const rows = await screen.findAllByTestId("member-row");
    expect(rows).toHaveLength(3);
    expect(within(rows[1]).getByText("You")).toBeInTheDocument();
    expect(within(rows[1]).getByText("−₹1,500.00")).toBeInTheDocument();
    expect(within(rows[0]).getByText("+₹1,500.00")).toBeInTheDocument();
    expect(within(rows[2]).getByText("Left group")).toBeInTheDocument();
  });

  it("shows an empty state when the group has no expenses", async () => {
    setup({
      analytics: {
        ...analytics,
        totals: {
          ...analytics.totals,
          totalSpent: 0,
          expenseCount: 0,
          largestExpense: null,
          firstExpenseDate: null,
          lastExpenseDate: null,
        },
        byMonth: [],
        byCategory: [],
      },
    });
    renderAt("/groups/g1/analytics");
    expect(await screen.findByText("Nothing to analyse yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "+ Add expense" })).toHaveAttribute(
      "href",
      "/groups/g1/expenses/new",
    );
  });

  it("shows an error with a retry when the request fails", async () => {
    mockApi({
      "/auth/me": { body: { user: { ...bob } } },
      "/groups/g1": { body: { group } },
      "/groups/g1/analytics": { status: 500, body: { error: { message: "Boom" } } },
    });
    renderAt("/groups/g1/analytics");
    expect(await screen.findByText(/went wrong/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again|retry/i })).toBeInTheDocument();
  });
});
