import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { getDb, closeDb } from "../db/connection.js";
import { runMigrations } from "../db/migrate.js";
import { env } from "../config/env.js";
import { shiftDays, todayInTimeZone } from "../recurring/schedule.js";
import { realtimeBus, type GroupActivityEvent } from "../realtime/groupEvents.js";
import {
  addEqualExpense,
  createGroup,
  PNG_BYTES,
  registerUser,
  type TestUser,
} from "../test-utils/groupFixtures.js";

const app = createApp();

beforeAll(() => runMigrations(getDb()));
afterAll(() => closeDb());

function body(payer: TestUser, people: TestUser[], overrides: Record<string, unknown> = {}) {
  return {
    description: "Dinner",
    amount: 90000,
    paidBy: payer.user.id,
    date: "2026-03-01",
    splitType: "equal",
    participants: people.map((u) => ({ userId: u.user.id })),
    ...overrides,
  };
}

const put = (url: string, as: TestUser, payload: object) =>
  request(app).put(url).set("Cookie", as.cookie).send(payload);
const del = (url: string, as: TestUser) => request(app).delete(url).set("Cookie", as.cookie);
const get = (url: string, as: TestUser) => request(app).get(url).set("Cookie", as.cookie);

async function balancesOf(groupId: string, as: TestUser): Promise<Record<string, number>> {
  const res = await get(`/api/groups/${groupId}/balances`, as);
  return Object.fromEntries(
    res.body.balances.map((b: { userId: string; balance: number }) => [b.userId, b.balance])
  );
}

async function recordEvents(run: () => Promise<unknown>): Promise<GroupActivityEvent[]> {
  const events: GroupActivityEvent[] = [];
  const stop = realtimeBus.onGroupEvent(({ event }) => events.push(event));
  await run();
  stop();
  return events;
}

/** Owner paid 1000 paise for all three; Cy settles up and is removed. Shares: 334, 333, 333. */
async function groupWithFormerMember(prefix: string) {
  const { groupId, users } = await createGroup(app, prefix);
  const [owner, , cy] = users;
  const expense = await addEqualExpense(app, groupId, owner, users, { description: "Diner", amount: 1000 });
  await request(app)
    .post(`/api/groups/${groupId}/settlements`)
    .set("Cookie", owner.cookie)
    .send({ fromUserId: cy.user.id, toUserId: owner.user.id, amount: 333, date: "2026-03-02" });
  const removed = await del(`/api/groups/${groupId}/members/${cy.user.id}`, owner);
  expect(removed.status).toBe(204);
  return { groupId, users, url: `/api/groups/${groupId}/expenses/${expense.id}` };
}

describe("PUT /api/groups/:groupId/expenses/:expenseId", () => {
  it("replaces the details and split, moves balances, and tells the group", async () => {
    const { groupId, users } = await createGroup(app, "edit-basic");
    const [owner, bea, cy] = users;
    const { id } = await addEqualExpense(app, groupId, owner, users, {
      description: "Diner",
      amount: 9000,
      notes: "old",
    });
    const url = `/api/groups/${groupId}/expenses/${id}`;
    await request(app).put(`${url}/receipt`).set("Cookie", owner.cookie).type("image/png").send(PNG_BYTES);

    let res!: request.Response;
    const events = await recordEvents(async () => {
      res = await put(
        url,
        owner,
        body(bea, [], {
          date: "2026-03-05",
          category: "Food",
          splitType: "shares",
          participants: [
            { userId: bea.user.id, shares: 2 },
            { userId: cy.user.id, shares: 1 },
          ],
        })
      );
    });

    expect(res.status).toBe(200);
    expect(res.body.expense).toMatchObject({
      id,
      description: "Dinner",
      amount: 90000,
      paidBy: bea.user.id,
      date: "2026-03-05",
      category: "Food",
      notes: null,
      splitType: "shares",
      createdBy: owner.user.id,
    });
    expect(res.body.expense.receipt).not.toBeNull();
    expect(res.body.expense.participants).toHaveLength(2);
    expect((await get(url, cy)).body.expense).toEqual(res.body.expense);
    expect(await balancesOf(groupId, owner)).toEqual({
      [owner.user.id]: 0,
      [bea.user.id]: 30000,
      [cy.user.id]: -30000,
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "expense.updated",
      expense: { id, description: "Dinner", amount: 90000 },
    });
  });

  it("keeps the currency unless a new one is sent", async () => {
    const { groupId, users } = await createGroup(app, "edit-currency");
    const created = await request(app)
      .post(`/api/groups/${groupId}/expenses`)
      .set("Cookie", users[0].cookie)
      .send(body(users[0], users));
    const { id } = created.body.expense;
    // Only rupees can be added now, but older expenses may have another currency.
    getDb().prepare("UPDATE expenses SET currency = 'USD' WHERE id = ?").run(id);
    const url = `/api/groups/${groupId}/expenses/${id}`;
    const res = await put(url, users[0], body(users[0], users));
    expect(res.body.expense.currency).toBe("USD");
  });

  it("doesn't move the odd paisa when only the description changes", async () => {
    const { groupId, users } = await createGroup(app, "edit-paisa");
    const { id } = await addEqualExpense(app, groupId, users[0], users, { description: "Diner", amount: 1000 });
    const url = `/api/groups/${groupId}/expenses/${id}`;
    const before = (await get(url, users[0])).body.expense.participants;
    expect(before.map((p: { amount: number }) => p.amount)).toEqual([334, 333, 333]);

    const res = await put(url, users[0], body(users[0], [...users].reverse(), { amount: 1000 }));
    expect(res.status).toBe(200);
    expect(res.body.expense.participants).toEqual(before);
  });

  it("is allowed for whoever added it, whoever paid, and the owner, but no other member", async () => {
    const { groupId, users } = await createGroup(app, "edit-perm", ["Owner", "Adder", "Payer", "Other"]);
    const [owner, adder, payer, other] = users;
    const created = await request(app)
      .post(`/api/groups/${groupId}/expenses`)
      .set("Cookie", adder.cookie)
      .send(body(payer, users));
    const url = `/api/groups/${groupId}/expenses/${created.body.expense.id}`;

    for (const u of [adder, payer, owner]) {
      expect((await put(url, u, body(payer, users))).status).toBe(200);
    }
    expect((await put(url, other, body(payer, users))).status).toBe(403);
    expect((await del(url, other)).status).toBe(403);

    const outsider = await registerUser(app, "edit-perm-x@example.com", "Outsider");
    expect((await put(url, outsider, body(payer, users))).status).toBe(404);
    expect((await del(url, outsider)).status).toBe(404);
    expect((await request(app).put(url).send(body(payer, users))).status).toBe(401);
    expect((await request(app).delete(url)).status).toBe(401);
  });

  it("changes nothing when the edit is invalid", async () => {
    const { groupId, users } = await createGroup(app, "edit-bad");
    const [owner] = users;
    const outsider = await registerUser(app, "edit-bad-x@example.com", "Outsider");
    const { id } = await addEqualExpense(app, groupId, owner, users, { description: "Diner", amount: 1000 });
    const url = `/api/groups/${groupId}/expenses/${id}`;
    const before = (await get(url, owner)).body;

    const events = await recordEvents(async () => {
      for (const bad of [
        body(owner, users, { amount: 0 }),
        body(owner, users, { date: "2026-02-30" }),
        body(owner, [owner, outsider]),
        body(outsider, users),
        body(owner, [owner, owner]),
        body(owner, [], { splitType: "exact", participants: [{ userId: owner.user.id, amount: 5 }] }),
      ]) {
        expect((await put(url, owner, bad)).status).toBe(400);
      }
    });
    expect(events).toEqual([]);
    expect((await get(url, owner)).body).toEqual(before);
  });

  it("won't touch an expense through another group", async () => {
    const a = await createGroup(app, "edit-cross-a");
    const b = await createGroup(app, "edit-cross-b");
    const { id } = await addEqualExpense(app, a.groupId, a.users[0], a.users, { description: "A", amount: 100 });
    const url = `/api/groups/${b.groupId}/expenses/${id}`;
    expect((await put(url, b.users[0], body(b.users[0], b.users))).status).toBe(404);
    expect((await del(url, b.users[0])).status).toBe(404);
  });

  it("lets a typo be fixed after someone left, but never moves their settled balance", async () => {
    const { groupId, users, url } = await groupWithFormerMember("edit-left");
    const [owner, bea, cy] = users;

    const typo = await put(url, owner, body(owner, users, { amount: 1000 }));
    expect(typo.status).toBe(200);
    expect(typo.body.expense.description).toBe("Dinner");

    const amount = await put(url, owner, body(owner, users, { amount: 2000 }));
    expect(amount.status).toBe(409);
    expect(amount.body.error.message).toMatch(/^Cy has left the group/);
    expect((await put(url, owner, body(owner, [owner, bea], { amount: 1000 }))).status).toBe(409);
    expect((await del(url, owner)).status).toBe(409);
    expect((await balancesOf(groupId, owner))[cy.user.id]).toBe(0);

    // The others can still change their own shares around Cy's.
    const exact = await put(
      url,
      owner,
      body(owner, [], {
        amount: 2000,
        splitType: "exact",
        participants: [
          { userId: owner.user.id, amount: 1000 },
          { userId: bea.user.id, amount: 667 },
          { userId: cy.user.id, amount: 333 },
        ],
      })
    );
    expect(exact.status).toBe(200);
    expect((await balancesOf(groupId, owner))[cy.user.id]).toBe(0);
  });
});

describe("DELETE /api/groups/:groupId/expenses/:expenseId", () => {
  it("removes the expense with its receipt, moves balances, and tells the group", async () => {
    const { groupId, users } = await createGroup(app, "del-basic");
    const [owner, bea] = users;
    const { id } = await addEqualExpense(app, groupId, bea, users, { description: "Oops", amount: 9000 });
    const url = `/api/groups/${groupId}/expenses/${id}`;
    await request(app).put(`${url}/receipt`).set("Cookie", bea.cookie).type("image/png").send(PNG_BYTES);

    const events = await recordEvents(async () => {
      expect((await del(url, bea)).status).toBe(204);
    });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "expense.deleted",
      expense: { id, description: "Oops", amount: 9000 },
    });
    expect((await get(url, owner)).status).toBe(404);
    expect((await get(`${url}/receipt`, owner)).status).toBe(404);
    expect((await del(url, bea)).status).toBe(404);
    expect(Object.values(await balancesOf(groupId, owner))).toEqual([0, 0, 0]);
    const rows = getDb()
      .prepare(
        `SELECT (SELECT COUNT(*) FROM expense_receipts WHERE expense_id = @id) +
                (SELECT COUNT(*) FROM expense_participants WHERE expense_id = @id) AS c`
      )
      .get({ id }) as { c: number };
    expect(rows.c).toBe(0);
  });
});

describe("expenses from a recurring schedule", () => {
  const today = () => todayInTimeZone(env.APP_TIMEZONE);

  async function weekly(prefix: string) {
    const { groupId, users } = await createGroup(app, prefix);
    const created = await request(app)
      .post(`/api/groups/${groupId}/recurring`)
      .set("Cookie", users[1].cookie)
      .send({
        ...body(users[0], users),
        date: undefined,
        frequency: "weekly",
        startDate: shiftDays(today(), -7),
      });
    expect(created.body.generated).toHaveLength(2);
    return { groupId, users, recurring: created.body.recurring, generated: created.body.generated };
  }

  /** Pretend time has passed: every day this schedule knows about moves back a week. */
  function aWeekLater(recurringId: string) {
    const db = getDb();
    const rec = db
      .prepare("SELECT start_date, next_date FROM recurring_expenses WHERE id = ?")
      .get(recurringId) as { start_date: string; next_date: string };
    db.prepare("UPDATE recurring_expenses SET start_date = ?, next_date = ? WHERE id = ?").run(
      shiftDays(rec.start_date, -7),
      shiftDays(rec.next_date, -7),
      recurringId
    );
    const rows = db
      .prepare(
        "SELECT id, expense_date, occurrence_date FROM expenses WHERE recurring_id = ? ORDER BY occurrence_date"
      )
      .all(recurringId) as Array<{ id: string; expense_date: string; occurrence_date: string }>;
    for (const r of rows) {
      db.prepare("UPDATE expenses SET expense_date = ?, occurrence_date = ? WHERE id = ?").run(
        shiftDays(r.expense_date, -7),
        shiftDays(r.occurrence_date, -7),
        r.id
      );
    }
  }

  it("can be edited by whoever set up the schedule, onto another occurrence's day", async () => {
    const { groupId, users, recurring, generated } = await weekly("rec-edit");
    const url = `/api/groups/${groupId}/expenses/${generated[0].id}`;
    const res = await put(url, users[1], body(users[0], users, { amount: 60000, date: today() }));
    expect(res.status).toBe(200);
    expect(res.body.expense).toMatchObject({ recurringId: recurring.id, date: today(), amount: 60000 });
  });

  it("moving one to the next due day doesn't swallow the next occurrence", async () => {
    const { groupId, users, recurring, generated } = await weekly("rec-move");
    const url = `/api/groups/${groupId}/expenses/${generated[1].id}`;
    const moved = await put(url, users[0], body(users[0], users, { date: shiftDays(today(), 7) }));
    expect(moved.status).toBe(200);

    aWeekLater(recurring.id);
    const list = await get(`/api/groups/${groupId}/expenses`, users[0]);
    expect(list.body.expenses.map((e: { date: string }) => e.date)).toEqual([
      today(),
      today(),
      shiftDays(today(), -14),
    ]);
  });

  it("a deleted one doesn't come back", async () => {
    const { groupId, users, generated } = await weekly("rec-del");
    await del(`/api/groups/${groupId}/expenses/${generated[1].id}`, users[0]);
    const list = await get(`/api/groups/${groupId}/expenses`, users[0]);
    expect(list.body.expenses.map((e: { id: string }) => e.id)).toEqual([generated[0].id]);
  });
});
