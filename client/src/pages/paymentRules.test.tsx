import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import { mockApi, bodyOf, alice, bob, carol, group, member } from "../test/mockApi";
import { renderAt } from "../test/renderAt";
import { describeActivity } from "../utils/activity";
import type { GroupActivityEvent, PaymentRule } from "../types";

beforeEach(() => vi.unstubAllGlobals());

const rule: PaymentRule = {
  id: "pr1",
  groupId: "g1",
  people: [
    { userId: alice.id, name: alice.name },
    { userId: bob.id, name: bob.name },
  ],
  createdBy: alice.id,
  createdAt: "2026-12-01",
};

const tx = (from: typeof alice, to: typeof alice, breaksRule = false) => ({
  from: from.id,
  to: to.id,
  amount: 60000,
  fromName: from.name,
  toName: to.name,
  breaksRule,
});

/** The server's rules can change under the page; Bob pays Carol instead of Alice once there's one. */
function setup(me: typeof alice, options: { rules?: PaymentRule[]; stuck?: boolean } = {}) {
  let rules = options.rules ?? [];
  const planBody = () => {
    const on = rules.length > 0;
    return {
      transactions: [on && !options.stuck ? tx(bob, carol) : tx(bob, alice, on)],
      method: "greedy",
      isMinimal: !(on && options.stuck),
      greedyTransactionCount: 1,
      changedByRules: on,
      unrestrictedTransactionCount: 1,
    };
  };
  const balances = [
    { userId: alice.id, balance: 60000, name: alice.name, email: alice.email },
    { userId: bob.id, balance: -60000, name: bob.name, email: bob.email },
  ];
  return mockApi({
    "/auth/me": { body: { user: me } },
    "/groups/g1": { body: { group } },
    "/groups/g1/members": { body: { members: [member(alice, "owner"), member(bob), member(carol)] } },
    "/groups/g1/balances": { body: { balances } },
    "/groups/g1/settlements": { body: { settlements: [] } },
    "/groups/g1/settlements/plan": () => ({ body: planBody() }),
    "/groups/g1/settlements/explanation": () => {
      const { transactions, ...quality } = planBody();
      return {
        body: {
          ...quality,
          rawObligationCount: 3,
          optimizedTransactionCount: 1,
          netBalances: balances,
          creditors: [balances[0]],
          debtors: [balances[1]],
          groups: [],
          steps: transactions.map((t, i) => ({
            ...t,
            step: i + 1,
            creditorRemainingBefore: 60000,
            creditorRemainingAfter: 0,
            debtorRemainingBefore: 60000,
            debtorRemainingAfter: 0,
          })),
        },
      };
    },
    "/groups/g1/payment-rules": () => ({ body: { rules } }),
    "POST /groups/g1/payment-rules": () => {
      rules = [rule];
      return { status: 201, body: { rule } };
    },
    "DELETE /groups/g1/payment-rules/pr1": () => {
      rules = [];
      return { status: 204 };
    },
  });
}

describe("payment rules on the balances page", () => {
  it("lets the owner keep any two people apart, and updates the plan", async () => {
    const fetchMock = setup(alice);
    renderAt("/groups/g1/balances");
    const add = await screen.findByRole("button", { name: "Add rule" });
    expect(add).toBeDisabled();

    fireEvent.change(screen.getByLabelText("First person"), { target: { value: bob.id } });
    // Nobody can be paired with themselves.
    const second = screen.getByLabelText("Second person");
    expect(within(second).queryByRole("option", { name: bob.name })).not.toBeInTheDocument();
    fireEvent.change(second, { target: { value: alice.id } });
    fireEvent.click(add);

    expect(
      await screen.findByText(/That's the fewest possible with your group's payment rules/)
    ).toBeInTheDocument();
    expect(bodyOf(fetchMock, "POST", "/groups/g1/payment-rules")).toEqual({ userIds: [bob.id, alice.id] });
    expect(screen.getByRole("list", { name: "Payment rules" })).toHaveTextContent(
      "Alice Rao (you) and Bob Shah don't pay each other"
    );
  });

  it("only offers a member rules about themselves", async () => {
    const fetchMock = setup(bob);
    renderAt("/groups/g1/balances");
    fireEvent.change(await screen.findByLabelText("Second person"), { target: { value: alice.id } });
    expect(screen.queryByLabelText("First person")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add rule" }));
    await screen.findByRole("list", { name: "Payment rules" });
    expect(bodyOf(fetchMock, "POST", "/groups/g1/payment-rules")).toEqual({ userIds: [bob.id, alice.id] });
  });

  it("removes a rule and goes back to the usual plan", async () => {
    setup(alice, { rules: [rule] });
    renderAt("/groups/g1/balances");
    fireEvent.click(await screen.findByRole("button", { name: /Remove the rule for Alice Rao/ }));
    await waitFor(() =>
      expect(screen.queryByRole("list", { name: "Payment rules" })).not.toBeInTheDocument()
    );
    expect(screen.getByText("1 payment settles the whole group. That's the fewest possible.")).toBeInTheDocument();
  });

  it("shows a rule to the other person without a remove button", async () => {
    setup(bob, { rules: [rule] });
    renderAt("/groups/g1/balances");
    expect(await screen.findByRole("list", { name: "Payment rules" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Remove the rule/ })).not.toBeInTheDocument();
  });

  it("flags a payment that has to go against a rule, and says why", async () => {
    setup(alice, { rules: [rule], stuck: true });
    renderAt("/groups/g1/balances");
    expect(await screen.findByText(/There's no way to settle up without this payment/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Why this settlement/ }));
    expect(await screen.findByText(/payment rules changed this plan/)).toHaveTextContent(
      "Without them it would take 1 payment."
    );
    expect(screen.getByText(/Some payments go against a rule/)).toBeInTheDocument();
  });

  it("describes rule changes for live toasts", () => {
    const event = {
      id: "ev1",
      type: "rule.added",
      groupId: "g1",
      groupName: "Goa trip",
      actor: { id: alice.id, name: alice.name },
      at: "2026-12-01T00:00:00Z",
      rule: { id: "pr1", names: ["Alice Rao", "Bob Shah"] },
    } as GroupActivityEvent;
    expect(describeActivity(event, bob.id)).toBe(
      "Alice Rao added a rule in Goa trip: Alice Rao and Bob Shah shouldn’t pay each other"
    );
    expect(describeActivity({ ...event, type: "rule.removed" }, bob.id)).toBe(
      "Alice Rao removed the rule between Alice Rao and Bob Shah in Goa trip"
    );
  });
});
