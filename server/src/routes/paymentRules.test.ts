import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { getDb, closeDb } from "../db/connection.js";
import { runMigrations } from "../db/migrate.js";
import { realtimeBus, type GroupActivityEvent } from "../realtime/groupEvents.js";
import { addEqualExpense, createGroup, registerUser, type TestUser } from "../test-utils/groupFixtures.js";

const app = createApp();

beforeAll(() => {
  runMigrations(getDb());
});

afterAll(() => {
  closeDb();
});

const as = (user: TestUser) => ({
  get: (url: string) => request(app).get(url).set("Cookie", user.cookie),
  del: (url: string) => request(app).delete(url).set("Cookie", user.cookie),
  addRule: (groupId: string, a: TestUser, b: TestUser) =>
    request(app)
      .post(`/api/groups/${groupId}/payment-rules`)
      .set("Cookie", user.cookie)
      .send({ userIds: [a.user.id, b.user.id] }),
});

const listRules = async (groupId: string, user: TestUser) =>
  (await as(user).get(`/api/groups/${groupId}/payment-rules`)).body.rules;

describe("payment rules", () => {
  it("lets a member add a rule about themselves, visible to the whole group", async () => {
    const { groupId, users: [owner, bea, cy] } = await createGroup(app, "rule-add");
    const res = await as(bea).addRule(groupId, bea, cy);
    expect(res.status).toBe(201);
    expect(res.body.rule).toMatchObject({ groupId, createdBy: bea.user.id });
    expect(res.body.rule.people.map((p: { name: string }) => p.name).sort()).toEqual(["Bea", "Cy"]);
    expect(await listRules(groupId, owner)).toEqual([res.body.rule]);
  });

  it("only lets the owner add a rule about two other people", async () => {
    const { groupId, users: [owner, bea, cy] } = await createGroup(app, "rule-owner");
    expect((await as(bea).addRule(groupId, owner, cy)).status).toBe(403);
    expect((await as(owner).addRule(groupId, bea, cy)).status).toBe(201);
  });

  it("refuses the same pair twice, in either order", async () => {
    const { groupId, users: [owner, bea] } = await createGroup(app, "rule-dup");
    expect((await as(owner).addRule(groupId, owner, bea)).status).toBe(201);
    for (const [a, b] of [[owner, bea], [bea, owner]]) {
      const res = await as(owner).addRule(groupId, a, b);
      expect(res.status).toBe(409);
      expect(res.body.error.message).toBe("There's already a rule for these two people");
    }
    expect(await listRules(groupId, owner)).toHaveLength(1);
  });

  it("rejects one person twice, a missing person, and someone outside the group", async () => {
    const { groupId, users: [owner] } = await createGroup(app, "rule-bad");
    const outsider = await registerUser(app, "rule-outsider@example.com", "Mallory");
    expect((await as(owner).addRule(groupId, owner, owner)).body.error.message).toBe(
      "Pick two different people"
    );
    const one = await request(app)
      .post(`/api/groups/${groupId}/payment-rules`)
      .set("Cookie", owner.cookie)
      .send({ userIds: [owner.user.id] });
    expect(one.status).toBe(400);
    const outside = await as(owner).addRule(groupId, owner, outsider);
    expect(outside.status).toBe(400);
    expect(outside.body.error.message).toBe("Both people must belong to the group");
  });

  it("hides rules from non-members and logged-out visitors", async () => {
    const { groupId, users: [owner, bea] } = await createGroup(app, "rule-private");
    const outsider = await registerUser(app, "rule-private-x@example.com", "Mallory");
    const { rule } = (await as(owner).addRule(groupId, owner, bea)).body;
    const url = `/api/groups/${groupId}/payment-rules`;
    expect((await as(outsider).get(url)).status).toBe(404);
    expect((await as(outsider).addRule(groupId, owner, bea)).status).toBe(404);
    expect((await as(outsider).del(`${url}/${rule.id}`)).status).toBe(404);
    expect((await request(app).get(url)).status).toBe(401);
  });

  it("can be removed by whoever added it or the owner, but not by the other person", async () => {
    const { groupId, users: [owner, bea, cy] } = await createGroup(app, "rule-remove");
    const url = `/api/groups/${groupId}/payment-rules`;
    const first = (await as(bea).addRule(groupId, bea, cy)).body.rule;
    expect((await as(cy).del(`${url}/${first.id}`)).status).toBe(403);
    expect((await as(bea).del(`${url}/${first.id}`)).status).toBe(204);
    const second = (await as(bea).addRule(groupId, bea, cy)).body.rule;
    expect((await as(owner).del(`${url}/${second.id}`)).status).toBe(204);
    expect((await as(owner).del(`${url}/${second.id}`)).status).toBe(404);
  });

  it("can't be removed through another group", async () => {
    const one = await createGroup(app, "rule-cross-1");
    const two = await createGroup(app, "rule-cross-2");
    const { rule } = (await as(one.users[0]).addRule(one.groupId, one.users[0], one.users[1])).body;
    const res = await as(two.users[0]).del(`/api/groups/${two.groupId}/payment-rules/${rule.id}`);
    expect(res.status).toBe(404);
    expect(await listRules(one.groupId, one.users[0])).toHaveLength(1);
  });

  it("goes when either person leaves, and when the group is deleted", async () => {
    const { groupId, users: [owner, bea, cy] } = await createGroup(app, "rule-leave");
    await as(owner).addRule(groupId, owner, bea);
    await as(owner).addRule(groupId, owner, cy);
    expect((await as(owner).del(`/api/groups/${groupId}/members/${bea.user.id}`)).status).toBe(204);
    const left = await listRules(groupId, owner);
    expect(left).toHaveLength(1);
    expect(left[0].people.map((p: { userId: string }) => p.userId)).toContain(cy.user.id);

    expect((await as(owner).del(`/api/groups/${groupId}`)).status).toBe(204);
    const count = getDb().prepare("SELECT COUNT(*) AS c FROM payment_rules WHERE group_id = ?");
    expect(count.get(groupId)).toEqual({ c: 0 });
  });

  it("tells the group live, with both names", async () => {
    const { groupId, users: [owner, bea] } = await createGroup(app, "rule-live");
    const events: GroupActivityEvent[] = [];
    const stop = realtimeBus.onGroupEvent(({ event }) => events.push(event));
    const { rule } = (await as(owner).addRule(groupId, owner, bea)).body;
    await as(owner).del(`/api/groups/${groupId}/payment-rules/${rule.id}`);
    stop();
    expect(events.map((e) => e.type)).toEqual(["rule.added", "rule.removed"]);
    expect([...events[0].rule!.names].sort()).toEqual(["Bea", "Owner"]);
  });
});

describe("settlement plan with payment rules", () => {
  type Tx = { from: string; to: string; amount: number; breaksRule: boolean };

  async function plan(groupId: string, user: TestUser) {
    return (await as(user).get(`/api/groups/${groupId}/settlements/plan`)).body;
  }

  it("routes around the pair, explains the same plan, and goes back when the rule is removed", async () => {
    const { groupId, users } = await createGroup(app, "rule-plan", ["Asha", "Ravi", "Meera", "Kabir"]);
    const [asha, ravi, meera, kabir] = users;
    // Meera owes Asha 500 and Kabir owes Ravi 300.
    await addEqualExpense(app, groupId, asha, [meera], { description: "Hotel", amount: 50000 });
    await addEqualExpense(app, groupId, ravi, [kabir], { description: "Taxi", amount: 50000 });

    const before = await plan(groupId, asha);
    expect(before).toMatchObject({ changedByRules: false, unrestrictedTransactionCount: 2 });
    const pays = (p: { transactions: Tx[] }, from: TestUser, to: TestUser) =>
      p.transactions.some((tx) => tx.from === from.user.id && tx.to === to.user.id);
    // Which of the two even plans is picked depends on the random ids.
    const partner = pays(before, meera, asha) ? asha : ravi;

    const { rule } = (await as(asha).addRule(groupId, partner, meera)).body;
    const after = await plan(groupId, asha);
    expect(after).toMatchObject({ changedByRules: true, isMinimal: true, unrestrictedTransactionCount: 2 });
    expect(after.transactions).toHaveLength(2);
    expect(pays(after, meera, partner)).toBe(false);
    expect(after.transactions.every((tx: Tx) => !tx.breaksRule)).toBe(true);

    const why = (await as(asha).get(`/api/groups/${groupId}/settlements/explanation`)).body;
    expect(why).toMatchObject({ changedByRules: true, optimizedTransactionCount: 2 });
    expect(why.steps.map((s: Tx) => [s.from, s.to, s.amount])).toEqual(
      after.transactions.map((t: Tx) => [t.from, t.to, t.amount])
    );

    await as(asha).del(`/api/groups/${groupId}/payment-rules/${rule.id}`);
    expect(await plan(groupId, asha)).toEqual(before);
  });

  it("flags a payment that can't avoid the rule, and still lets it be recorded", async () => {
    const { groupId, users: [owner, bea] } = await createGroup(app, "rule-stuck", ["Owner", "Bea"]);
    await addEqualExpense(app, groupId, owner, [owner, bea], { description: "Dinner", amount: 1000 });
    await as(bea).addRule(groupId, owner, bea);

    const { transactions, isMinimal } = await plan(groupId, bea);
    expect(isMinimal).toBe(false);
    expect(transactions).toMatchObject([
      { from: bea.user.id, to: owner.user.id, amount: 500, breaksRule: true },
    ]);

    const recorded = await request(app)
      .post(`/api/groups/${groupId}/settlements`)
      .set("Cookie", bea.cookie)
      .send({ fromUserId: bea.user.id, toUserId: owner.user.id, amount: 500, date: "2026-12-01" });
    expect(recorded.status).toBe(201);
    expect((await plan(groupId, bea)).transactions).toEqual([]);
  });
});
