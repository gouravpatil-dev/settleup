import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { mockApi, bodyOf, initOf, expenseFixture, alice, bob, carol, group, member } from "../test/mockApi";
import { renderAt } from "../test/renderAt";
import { fakeSockets, latestSocket } from "../test/fakeSocket";
import { GROUP_EVENT } from "../services/realtime";
import { describeActivity } from "../utils/activity";
import type { GroupActivityEvent } from "../types";

const URL_E1 = "/groups/g1/expenses/e1";

beforeEach(() => {
  vi.unstubAllGlobals();
  fakeSockets.length = 0;
});

function setup(
  opts: { me?: typeof alice; expense?: Record<string, unknown>; members?: ReturnType<typeof member>[] } = {}
) {
  const { me = alice, members = [member(alice, "owner"), member(bob), member(carol)] } = opts;
  const state: { expense: Record<string, unknown> | null; saveError: string | null } = {
    expense: expenseFixture(opts.expense),
    saveError: null,
  };
  const failed = (message: string) => ({ status: 409, body: { error: { message } } });
  const fetchMock = mockApi({
    "/auth/me": { body: { user: me } },
    "/groups/g1": { body: { group } },
    "/groups/g1/members": { body: { members } },
    "/groups/g1/expenses": { body: { expenses: [] } },
    "/groups/g1/balances": { body: { balances: [] } },
    [URL_E1]: () =>
      state.expense
        ? { body: { expense: state.expense } }
        : { status: 404, body: { error: { message: "Expense not found" } } },
    [`PUT ${URL_E1}`]: (init) => {
      if (state.saveError) return failed(state.saveError);
      state.expense = { ...state.expense, description: JSON.parse(String(init?.body)).description };
      return { body: { expense: state.expense } };
    },
    [`DELETE ${URL_E1}`]: () => (state.saveError ? failed(state.saveError) : { status: 204 }),
  });
  return { fetchMock, state };
}

const openEdit = async () => {
  renderAt(`${URL_E1}/edit`);
  return (await screen.findByLabelText("What was it for?")) as HTMLInputElement;
};
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

describe("ExpenseDetails: edit and delete buttons", () => {
  it.each([
    ["the group owner", alice, { createdBy: bob.id, paidBy: carol.id }, true],
    ["whoever added it", bob, { createdBy: bob.id, paidBy: carol.id }, true],
    ["whoever paid", bob, { createdBy: null, paidBy: bob.id }, true],
    ["any other member", bob, { createdBy: alice.id, paidBy: carol.id }, false],
  ])("for %s", async (_who, me, expense, shown) => {
    setup({ me, expense });
    renderAt(URL_E1);
    await screen.findByRole("heading", { name: "Dinner" });
    expect(screen.queryAllByRole("link", { name: "Edit" })).toHaveLength(shown ? 1 : 0);
    expect(screen.queryAllByRole("button", { name: "Delete" })).toHaveLength(shown ? 1 : 0);
  });

  it("deletes after confirming and returns to the group", async () => {
    const { fetchMock } = setup();
    renderAt(URL_E1);
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(/₹900\.00/);
    expect(initOf(fetchMock, "DELETE", URL_E1)).toBeUndefined();

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete expense" }));
    expect(await screen.findByRole("heading", { name: "Goa trip" })).toBeInTheDocument();
    expect(screen.getByText('Deleted "Dinner"')).toBeInTheDocument();
  });

  it("stays on the page with the reason when deleting is refused", async () => {
    const { state } = setup();
    state.saveError = "Cy has left the group";
    renderAt(URL_E1);
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete expense" }));
    expect(await screen.findByText("Cy has left the group")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeEnabled();
  });
});

describe("EditExpense", () => {
  it("fixes a typo, sending everything else back unchanged", async () => {
    const { fetchMock } = setup({
      expense: {
        description: "Diner",
        amount: 100050,
        category: "Food",
        notes: "Window table",
        currency: "USD",
        splitType: "exact",
        paidBy: bob.id,
        participants: [
          { userId: carol.id, amount: 60050, percentage: null, shares: null },
          { userId: bob.id, amount: 40000, percentage: null, shares: null },
        ],
      },
    });
    const description = await openEdit();
    expect(description.value).toBe("Diner");
    expect(screen.queryByLabelText(/^Repeat/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Receipt/)).not.toBeInTheDocument();

    fireEvent.change(description, { target: { value: "Dinner" } });
    save();
    expect(await screen.findByText(/Saved "Dinner"/)).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Dinner" })).toBeInTheDocument();
    expect(bodyOf(fetchMock, "PUT", URL_E1)).toEqual({
      description: "Dinner",
      amount: 100050,
      currency: "USD",
      paidBy: bob.id,
      date: "2026-03-01",
      category: "Food",
      notes: "Window table",
      splitType: "exact",
      participants: [
        { userId: carol.id, amount: 60050 },
        { userId: bob.id, amount: 40000 },
      ],
    });
  });

  it.each([
    ["percentage", { percentage: 62.5, shares: null }, { percentage: 37.5, shares: null }],
    ["shares", { percentage: null, shares: 5 }, { percentage: null, shares: 3 }],
  ] as const)("starts from the saved %s split", async (splitType, a, b) => {
    const { fetchMock } = setup({
      expense: {
        splitType,
        participants: [
          { userId: alice.id, amount: 56250, ...a },
          { userId: bob.id, amount: 33750, ...b },
        ],
      },
    });
    await openEdit();
    save();
    await waitFor(() => expect(bodyOf(fetchMock, "PUT", URL_E1)).toBeDefined());
    const key = splitType === "shares" ? "shares" : "percentage";
    expect(bodyOf(fetchMock, "PUT", URL_E1)).toMatchObject({
      splitType,
      participants: [
        { userId: alice.id, [key]: a[key] },
        { userId: bob.id, [key]: b[key] },
      ],
    });
  });

  it("keeps someone who left the group on the expense", async () => {
    const { fetchMock } = setup({ members: [member(alice, "owner"), member(bob)] });
    await openEdit();
    expect(screen.getByRole("checkbox", { name: /Former member/ })).toBeChecked();
    save();
    await waitFor(() => expect(bodyOf(fetchMock, "PUT", URL_E1)).toBeDefined());
    expect(bodyOf(fetchMock, "PUT", URL_E1)).toMatchObject({
      participants: [{ userId: alice.id }, { userId: bob.id }, { userId: carol.id }],
    });
  });

  it("shows why a save was refused and keeps what was typed", async () => {
    const { state } = setup();
    state.saveError = "Carol has left the group";
    const description = await openEdit();
    fireEvent.change(description, { target: { value: "Lunch" } });
    save();
    expect(await screen.findByText("Carol has left the group")).toBeInTheDocument();
    expect(description.value).toBe("Lunch");
  });

  it("doesn't offer the form to someone who can't edit", async () => {
    setup({ me: bob });
    renderAt(`${URL_E1}/edit`);
    expect(await screen.findByText(/Only the person who added this expense/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  });

  it("warns when the expense changes meanwhile, without losing what was typed", async () => {
    const { state } = setup();
    const description = await openEdit();
    act(() => latestSocket().serverConnect());
    fireEvent.change(description, { target: { value: "My version" } });

    const event = (id: string) => ({
      id,
      type: "expense.updated",
      groupId: "g1",
      groupName: "Goa trip",
      actor: { id: bob.id, name: "Bob Shah" },
      at: "2026-12-27T10:00:00.000Z",
      expense: { id: "e1", description: "Bob's version", amount: 90000, currency: "INR" },
    });
    state.expense = expenseFixture({ description: "Bob's version" });
    act(() => latestSocket().serverEmit(GROUP_EVENT, event("ev-1")));
    expect(await screen.findByText(/changed while you were editing/)).toBeInTheDocument();
    expect(description.value).toBe("My version");

    fireEvent.click(screen.getByRole("button", { name: "Load latest version" }));
    expect((screen.getByLabelText("What was it for?") as HTMLInputElement).value).toBe("Bob's version");
    expect(screen.queryByText(/changed while you were editing/)).not.toBeInTheDocument();

    // Deleted under us: say so, and still keep the form.
    state.expense = null;
    act(() => latestSocket().serverEmit(GROUP_EVENT, event("ev-2")));
    expect(await screen.findByText(/Couldn't refresh this expense: Expense not found/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
  });
});

describe("describeActivity for edits", () => {
  it("names the expense", () => {
    const event = {
      id: "x",
      type: "expense.updated",
      groupId: "g1",
      groupName: "Goa trip",
      actor: { id: alice.id, name: "Alice Rao" },
      at: "2026-12-27T10:00:00.000Z",
      expense: { id: "e1", description: "Dinner", amount: 90000, currency: "INR" },
    } satisfies GroupActivityEvent;
    expect(describeActivity(event, bob.id)).toBe("Alice Rao edited “Dinner” in Goa trip");
    expect(describeActivity({ ...event, type: "expense.deleted" }, bob.id)).toBe(
      "Alice Rao deleted “Dinner” (₹900.00) in Goa trip"
    );
  });
});
