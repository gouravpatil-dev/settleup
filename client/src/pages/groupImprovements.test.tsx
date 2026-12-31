import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { alice, bob, bodyOf, carol, expenseFixture, group, initOf, member, mockApi } from "../test/mockApi";
import { renderAt } from "../test/renderAt";
import { filterExpenses, FORMER, NO_CATEGORY, categoriesOf, type ExpenseFilters } from "../utils/expenseFilters";
import { describeActivity, describeChange, lostAccess } from "../utils/activity";
import type { Expense, GroupActivityEvent } from "../types";

beforeEach(() => vi.unstubAllGlobals());

const expense = (over: Record<string, unknown>) => expenseFixture(over) as Expense;
// Newest first, like the server.
const EXPENSES = [
  expense({ id: "e3", description: "Taxi", amount: 120000, paidBy: bob.id, date: "2026-03-03" }),
  expense({ id: "e2", description: "Lunch", amount: 45050, category: "food ", notes: "Beach shack", date: "2026-03-02" }),
  expense({ id: "e1", description: "Dinner", category: "Food", paidBy: "u-gone", date: "2026-03-01" }),
];
const NAMES = new Map([[alice.id, alice.name], [bob.id, bob.name]]);

describe("filterExpenses", () => {
  const ids = (filters: Partial<ExpenseFilters>) =>
    filterExpenses(
      EXPENSES,
      { q: "", payer: "", category: "", from: "", to: "", sort: "newest", ...filters },
      NAMES
    ).map((e) => e.id);

  it.each<[string, Partial<ExpenseFilters>, string[]]>([
    ["nothing set", {}, ["e3", "e2", "e1"]],
    ["words in any field and order", { q: "shack LUNCH" }, ["e2"]],
    ["the payer's name", { q: "bob" }, ["e3"]],
    ["an amount typed with a comma", { q: "₹1,200" }, ["e3"]],
    ["a payer", { payer: alice.id }, ["e2"]],
    ["former members", { payer: FORMER }, ["e1"]],
    ["a category, however it was typed", { category: "food" }, ["e2", "e1"]],
    ["no category", { category: NO_CATEGORY }, ["e3"]],
    ["dates, both ends included", { from: "2026-03-01", to: "2026-03-02" }, ["e2", "e1"]],
    ["oldest first", { sort: "oldest" }, ["e1", "e2", "e3"]],
    ["largest first", { sort: "largest" }, ["e3", "e1", "e2"]],
    ["no match", { q: "taxi", payer: alice.id }, []],
  ])("by %s", (_name, filters, expected) => expect(ids(filters)).toEqual(expected));

  it("lists each category once, with none last", () => {
    expect(categoriesOf(EXPENSES).map((c) => c.label)).toEqual(["food", "No category"]);
  });
});

function setup(
  opts: { me?: typeof alice; myBalance?: number; expenses?: Expense[]; activity?: object } = {}
) {
  const { me = alice, myBalance = 0, expenses = EXPENSES } = opts;
  let current = group;
  return mockApi({
    "/auth/me": { body: { user: me } },
    "/groups": { body: { groups: [] } },
    "/groups/g1": () => ({ body: { group: current } }),
    "PATCH /groups/g1": (init) => {
      current = { ...group, ...JSON.parse(String(init?.body)) };
      return { body: { group: current } };
    },
    "/groups/g1/members": { body: { members: [member(alice, "owner"), member(bob), member(carol)] } },
    "/groups/g1/expenses": { body: { expenses } },
    "/groups/g1/balances": { body: { balances: [{ userId: me.id, balance: myBalance, name: me.name }] } },
    "/groups/g1/invite": { body: { invite: null } },
    "/groups/g1/activity": { body: opts.activity ?? { activity: [], hasMore: false } },
    "DELETE /groups/g1/members/u-bob": { status: 204 },
    "POST /groups/g1/expenses": { status: 201, body: { expense: EXPENSES[0] } },
  });
}

describe("Expenses page", () => {
  it("filters, totals what matches, and keeps filters in the URL", async () => {
    setup();
    renderAt("/groups/g1/expenses");
    fireEvent.change(await screen.findByLabelText("Search"), { target: { value: "lunch" } });
    expect(screen.getByText(/of 3 expenses/)).toHaveTextContent("1 of 3 expenses · ₹450.50");
    expect(screen.queryByText("Taxi")).not.toBeInTheDocument();
    expect(window.location.search).toBe("?q=lunch");

    fireEvent.change(screen.getByLabelText("Paid by"), { target: { value: bob.id } });
    expect(screen.getByText("No expenses match")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("Taxi")).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("opens with the filters from the URL and ignores a bad sort", async () => {
    setup();
    renderAt("/groups/g1/expenses?category=food&sort=constructor");
    expect(await screen.findByText(/of 3 expenses/)).toHaveTextContent("2 of 3 expenses");
    expect(screen.getByLabelText("Sort")).toHaveValue("newest");
  });

  it("shows long lists 50 at a time", async () => {
    setup({ expenses: Array.from({ length: 60 }, (_, i) => expense({ id: `x${i}`, description: `Item ${i}` })) });
    renderAt("/groups/g1/expenses");
    fireEvent.click(await screen.findByRole("button", { name: "Show more (10 left)" }));
    expect(screen.getByText("Item 59")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Show more/ })).not.toBeInTheDocument();
  });
});

describe("renaming and leaving a group", () => {
  it("lets the owner rename in place", async () => {
    const fetchMock = setup();
    renderAt("/groups/g1");
    fireEvent.click(await screen.findByRole("button", { name: "Rename" }));
    fireEvent.change(screen.getByLabelText("Group name"), { target: { value: " Goa 2026 " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { name: "Goa 2026" })).toBeInTheDocument();
    expect(bodyOf(fetchMock, "PATCH", "/groups/g1")).toEqual({ name: "Goa 2026" });
    expect(screen.queryByRole("button", { name: "Leave group" })).not.toBeInTheDocument();
  });

  it("lets a settled member leave after confirming, but not rename", async () => {
    const fetchMock = setup({ me: bob });
    renderAt("/groups/g1");
    fireEvent.click(await screen.findByRole("button", { name: "Leave group" }));
    expect(screen.queryByRole("button", { name: "Rename" })).not.toBeInTheDocument();
    const dialog = await screen.findByRole("alertdialog");
    expect(initOf(fetchMock, "DELETE", "/members/u-bob")).toBeUndefined();
    fireEvent.click(within(dialog).getByRole("button", { name: "Leave group" }));
    expect(await screen.findByText('You left "Goa trip"')).toBeInTheDocument();
    expect(window.location.pathname).toBe("/groups");
  });

  it("asks a member who owes money to settle up first", async () => {
    setup({ me: bob, myBalance: -500 });
    renderAt("/groups/g1");
    expect(await screen.findByRole("button", { name: "Leave group" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Settle up" })).toHaveAttribute("href", "/groups/g1/balances");
  });
});

const event = (over: Partial<GroupActivityEvent>): GroupActivityEvent => ({
  id: "a1",
  type: "expense.updated",
  groupId: "g1",
  groupName: "Goa trip",
  actor: { id: alice.id, name: alice.name },
  at: "2026-12-27T10:00:00.000Z",
  expense: { id: "e1", description: "Dinner", amount: 120000, currency: "INR" },
  ...over,
});

describe("Activity page", () => {
  it("groups by local day, says what an edit changed, and loads older entries", async () => {
    const fetchMock = setup({
      activity: {
        activity: [
          // 00:30 on the 28th in India
          event({ id: "a2", at: "2026-12-27T19:00:00.000Z", type: "member.left", actor: { id: bob.id, name: bob.name } }),
          event({ before: { description: "Diner", amount: 90000 } }),
        ],
        hasMore: true,
      },
    });
    renderAt("/groups/g1/activity");
    expect(await screen.findByRole("heading", { name: "28 Dec 2026" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "27 Dec 2026" })).toBeInTheDocument();
    expect(screen.getByText("Bob Shah left the group")).toBeInTheDocument();
    expect(screen.getByText("You edited “Dinner”")).toBeInTheDocument();
    expect(screen.getByText(/Was called “Diner” · ₹900\.00 → ₹1,200\.00/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show older" }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/activity?limit=100"))).toBe(true)
    );
  });

  it("describes a rename, and leaving as losing access only for the person who left", () => {
    const renamed = event({ type: "group.renamed", previousName: "Goa" });
    expect(describeActivity(renamed, bob.id)).toBe("Alice Rao renamed “Goa” to “Goa trip”");
    expect(describeChange(event({ before: {} }))).toBeNull();
    const left = event({ type: "member.left", member: { userId: bob.id, name: bob.name } });
    expect(lostAccess(left, bob.id)).toBe(true);
    expect(lostAccess(left, alice.id)).toBe(false);
  });
});

it("saves notes with a new expense", async () => {
  const fetchMock = setup();
  renderAt("/groups/g1/expenses/new");
  fireEvent.change(await screen.findByLabelText("What was it for?"), { target: { value: "Taxi" } });
  fireEvent.change(screen.getByLabelText("Amount₹"), { target: { value: "1200" } });
  fireEvent.change(screen.getByLabelText("Notes (optional)"), { target: { value: " Airport run " } });
  fireEvent.click(screen.getByRole("button", { name: "Save expense" }));
  await waitFor(() =>
    expect(bodyOf(fetchMock, "POST", "/groups/g1/expenses")).toMatchObject({ notes: "Airport run" })
  );
});
