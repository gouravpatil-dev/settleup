import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { getDb, closeDb } from "../db/connection.js";
import { runMigrations } from "../db/migrate.js";
import { extractSessionCookie } from "../test-utils/cookies.js";

const app = createApp();

beforeAll(() => {
  runMigrations(getDb());
});

afterAll(() => {
  closeDb();
});

async function registerUser(email: string, name: string) {
  const res = await request(app).post("/api/auth/register").send({
    email,
    name,
    password: "correct-horse-battery",
  });
  return { cookie: extractSessionCookie(res), user: res.body.user };
}

async function groupWith(ownerCookie: string, name: string, memberEmails: string[]) {
  const res = await request(app).post("/api/groups").set("Cookie", ownerCookie).send({ name });
  const groupId = res.body.group.id as string;
  for (const email of memberEmails) {
    await request(app)
      .post(`/api/groups/${groupId}/members`)
      .set("Cookie", ownerCookie)
      .send({ email });
  }
  return groupId;
}

describe("GET /api/groups/:groupId/analytics", () => {
  it("requires a session", async () => {
    const res = await request(app).get(
      "/api/groups/00000000-0000-4000-8000-000000000000/analytics",
    );
    expect(res.status).toBe(401);
  });

  it("returns 404 for a non-member, without revealing the group exists", async () => {
    const owner = await registerUser("an-owner1@example.com", "Owner");
    const outsider = await registerUser("an-outsider@example.com", "Outsider");
    const groupId = await groupWith(owner.cookie, "Private", []);

    const res = await request(app)
      .get(`/api/groups/${groupId}/analytics`)
      .set("Cookie", outsider.cookie);
    expect(res.status).toBe(404);
  });

  it("rejects a malformed group id", async () => {
    const owner = await registerUser("an-owner2@example.com", "Owner");
    const res = await request(app)
      .get("/api/groups/not-a-uuid/analytics")
      .set("Cookie", owner.cookie);
    expect(res.status).toBe(400);
  });

  it("returns empty analytics for a new group", async () => {
    const owner = await registerUser("an-owner3@example.com", "Owner");
    const groupId = await groupWith(owner.cookie, "Empty", []);

    const res = await request(app)
      .get(`/api/groups/${groupId}/analytics`)
      .set("Cookie", owner.cookie);
    expect(res.status).toBe(200);
    expect(res.body.analytics.currency).toBe("INR");
    expect(res.body.analytics.totals.totalSpent).toBe(0);
    expect(res.body.analytics.byMonth).toEqual([]);
    expect(res.body.analytics.byCategory).toEqual([]);
    expect(res.body.analytics.byMember).toEqual([
      expect.objectContaining({ userId: owner.user.id, name: "Owner", isMember: true, paid: 0 }),
    ]);
  });

  it("aggregates real expenses and settlements end to end, in camelCase", async () => {
    const owner = await registerUser("an-owner4@example.com", "Asha");
    const member = await registerUser("an-member4@example.com", "Bilal");
    const groupId = await groupWith(owner.cookie, "Trip", [member.user.email]);
    const both = [{ userId: owner.user.id }, { userId: member.user.id }];

    const add = (body: object) =>
      request(app).post(`/api/groups/${groupId}/expenses`).set("Cookie", owner.cookie).send(body);
    await add({
      description: "Hotel",
      amount: 600000,
      paidBy: owner.user.id,
      date: "2026-09-02",
      splitType: "equal",
      category: "Stay",
      participants: both,
    });
    await add({
      description: "Dinner",
      amount: 200000,
      paidBy: member.user.id,
      date: "2026-11-15",
      splitType: "equal",
      category: "food",
      participants: both,
    });
    await add({
      description: "Lunch",
      amount: 100000,
      paidBy: owner.user.id,
      date: "2026-11-16",
      splitType: "equal",
      category: "Food",
      participants: both,
    });
    await request(app)
      .post(`/api/groups/${groupId}/settlements`)
      .set("Cookie", member.cookie)
      .send({
        fromUserId: member.user.id,
        toUserId: owner.user.id,
        amount: 100000,
        date: "2026-11-20",
      });

    const res = await request(app)
      .get(`/api/groups/${groupId}/analytics`)
      .set("Cookie", member.cookie);
    expect(res.status).toBe(200);
    const { totals, byMonth, byCategory, byMember } = res.body.analytics;

    expect(totals).toMatchObject({
      totalSpent: 900000,
      expenseCount: 3,
      averageExpense: 300000,
      firstExpenseDate: "2026-09-02",
      lastExpenseDate: "2026-11-16",
      totalSettled: 100000,
      settlementCount: 1,
      // Asha paid 7000 and consumed 4500 -> +2500, minus 1000 received.
      outstanding: 150000,
    });
    expect(totals.largestExpense).toMatchObject({ description: "Hotel", amount: 600000 });
    expect(byMonth.map((m: { month: string }) => m.month)).toEqual([
      "2026-09",
      "2026-10",
      "2026-11",
    ]);
    expect(byCategory).toEqual([
      { category: "Stay", total: 600000, count: 1 },
      // "food" and "Food" are one category; tie on spelling count -> first seen.
      expect.objectContaining({ total: 300000, count: 2 }),
    ]);
    const asha = byMember.find((m: { userId: string }) => m.userId === owner.user.id);
    expect(asha).toMatchObject({
      name: "Asha",
      paid: 700000,
      share: 450000,
      settledIn: 100000,
      balance: 150000,
    });

    // Must agree with the balances endpoint.
    const balRes = await request(app)
      .get(`/api/groups/${groupId}/balances`)
      .set("Cookie", owner.cookie);
    for (const b of balRes.body.balances) {
      expect(byMember.find((m: { userId: string }) => m.userId === b.userId).balance).toBe(
        b.balance,
      );
    }
  });

  it("keeps a removed member's history, named and flagged as a former member", async () => {
    const owner = await registerUser("an-owner5@example.com", "Owner");
    const leaver = await registerUser("an-leaver5@example.com", "Leaver");
    const groupId = await groupWith(owner.cookie, "Flat", [leaver.user.email]);

    await request(app)
      .post(`/api/groups/${groupId}/expenses`)
      .set("Cookie", owner.cookie)
      .send({
        description: "Groceries",
        amount: 40000,
        paidBy: leaver.user.id,
        date: "2026-10-01",
        splitType: "equal",
        participants: [{ userId: owner.user.id }, { userId: leaver.user.id }],
      });
    // Removal requires a zero balance, so the owner pays them back first.
    await request(app)
      .post(`/api/groups/${groupId}/settlements`)
      .set("Cookie", owner.cookie)
      .send({
        fromUserId: owner.user.id,
        toUserId: leaver.user.id,
        amount: 20000,
        date: "2026-10-02",
      });
    const del = await request(app)
      .delete(`/api/groups/${groupId}/members/${leaver.user.id}`)
      .set("Cookie", owner.cookie);
    expect(del.status).toBe(204);

    const res = await request(app)
      .get(`/api/groups/${groupId}/analytics`)
      .set("Cookie", owner.cookie);
    const gone = res.body.analytics.byMember.find(
      (m: { userId: string }) => m.userId === leaver.user.id,
    );
    expect(gone).toMatchObject({
      name: "Leaver",
      isMember: false,
      paid: 40000,
      settledIn: 20000,
      balance: 0,
    });
    expect(res.body.analytics.totals.totalSpent).toBe(40000);
  });
});
