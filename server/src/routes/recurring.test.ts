import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { getDb, closeDb } from "../db/connection.js";
import { runMigrations } from "../db/migrate.js";
import { env } from "../config/env.js";
import { shiftDays, todayInTimeZone } from "../recurring/schedule.js";
import { realtimeBus, type GroupActivityEvent } from "../realtime/groupEvents.js";
import { createGroup, type TestUser } from "../test-utils/groupFixtures.js";

const app = createApp();
const today = () => todayInTimeZone(env.APP_TIMEZONE);

beforeAll(() => runMigrations(getDb()));
afterAll(() => closeDb());

function body(users: TestUser[], overrides: Record<string, unknown> = {}) {
  return {
    description: "Netflix",
    amount: 64900,
    paidBy: users[0].user.id,
    frequency: "weekly",
    startDate: today(),
    splitType: "equal",
    participants: users.map((u) => ({ userId: u.user.id })),
    ...overrides,
  };
}

describe("/api/groups/:groupId/recurring", () => {
  it("creates a schedule, adds today's expense, and lists it", async () => {
    const { groupId, users } = await createGroup(app, "rec-create");
    const events: GroupActivityEvent[] = [];
    const stop = realtimeBus.onGroupEvent(({ event }) => events.push(event));

    const res = await request(app)
      .post(`/api/groups/${groupId}/recurring`)
      .set("Cookie", users[1].cookie)
      .send(body(users, { startDate: shiftDays(today(), -14) }));
    stop();

    expect(res.status).toBe(201);
    expect(res.body.recurring).toMatchObject({
      description: "Netflix",
      frequency: "weekly",
      interval: 1,
      active: true,
      occurrencesGenerated: 3,
      nextDate: shiftDays(today(), 7),
      createdBy: users[1].user.id,
    });
    expect(res.body.generated.map((e: { date: string }) => e.date)).toEqual([
      shiftDays(today(), -14),
      shiftDays(today(), -7),
      today(),
    ]);
    expect(events.map((e) => e.type)).toEqual(["recurring.created"]);
    expect(events[0].recurring).toMatchObject({ description: "Netflix", count: 3 });

    const expenses = await request(app)
      .get(`/api/groups/${groupId}/expenses`)
      .set("Cookie", users[0].cookie);
    expect(expenses.body.expenses).toHaveLength(3);
    expect(expenses.body.expenses[0].recurringId).toBe(res.body.recurring.id);

    const list = await request(app)
      .get(`/api/groups/${groupId}/recurring`)
      .set("Cookie", users[2].cookie);
    expect(list.status).toBe(200);
    expect(list.body.recurring).toHaveLength(1);
    expect(list.body.recurring[0].participants).toHaveLength(3);
  });

  it("catches up when the group is next opened", async () => {
    const { groupId, users } = await createGroup(app, "rec-lazy");
    const created = await request(app)
      .post(`/api/groups/${groupId}/recurring`)
      .set("Cookie", users[0].cookie)
      .send(body(users, { startDate: shiftDays(today(), 1) }));
    expect(created.body.generated).toEqual([]);

    // Pretend a day has passed: move the schedule's next date to today.
    getDb()
      .prepare("UPDATE recurring_expenses SET start_date = ?, next_date = ? WHERE id = ?")
      .run(today(), today(), created.body.recurring.id);

    const events: GroupActivityEvent[] = [];
    const stop = realtimeBus.onGroupEvent(({ event }) => events.push(event));
    const balances = await request(app)
      .get(`/api/groups/${groupId}/balances`)
      .set("Cookie", users[1].cookie);
    stop();

    expect(balances.status).toBe(200);
    const payer = balances.body.balances.find((b: { userId: string }) => b.userId === users[0].user.id);
    expect(payer.balance).toBe(43266); // paid 649.00, owes 216.34 of it
    expect(events.map((e) => e.type)).toEqual(["expense.created"]);
    expect(events[0].actor.id).toBe(users[0].user.id);
  });

  it("pauses, resumes and deletes", async () => {
    const { groupId, users } = await createGroup(app, "rec-manage");
    const created = await request(app)
      .post(`/api/groups/${groupId}/recurring`)
      .set("Cookie", users[1].cookie)
      .send(body(users, { frequency: "monthly", startDate: shiftDays(today(), 3) }));
    const url = `/api/groups/${groupId}/recurring/${created.body.recurring.id}`;

    const paused = await request(app).patch(url).set("Cookie", users[1].cookie).send({ active: false });
    expect(paused.status).toBe(200);
    expect(paused.body.recurring.active).toBe(false);

    // Someone else (not the creator, not the owner) can't touch it.
    const blocked = await request(app).patch(url).set("Cookie", users[2].cookie).send({ active: true });
    expect(blocked.status).toBe(403);

    const resumed = await request(app).patch(url).set("Cookie", users[0].cookie).send({ active: true });
    expect(resumed.status).toBe(200);
    expect(resumed.body.recurring.active).toBe(true);

    expect((await request(app).delete(url).set("Cookie", users[2].cookie)).status).toBe(403);
    expect((await request(app).delete(url).set("Cookie", users[1].cookie)).status).toBe(204);
    expect((await request(app).get(url).set("Cookie", users[1].cookie)).status).toBe(404);
  });

  it("validates the schedule", async () => {
    const { groupId, users } = await createGroup(app, "rec-validate");
    const post = (overrides: Record<string, unknown>) =>
      request(app)
        .post(`/api/groups/${groupId}/recurring`)
        .set("Cookie", users[0].cookie)
        .send(body(users, overrides));

    const badFrequency = await post({ frequency: "daily" });
    expect(badFrequency.status).toBe(400);
    expect(badFrequency.body.error.message).toMatch(/weekly, monthly or yearly/);

    const endBeforeStart = await post({ endDate: shiftDays(today(), -1) });
    expect(endBeforeStart.status).toBe(400);
    expect(endBeforeStart.body.error.message).toMatch(/end date can't be before/);

    expect((await post({ startDate: "2026-02-30" })).status).toBe(400);
    expect((await post({ interval: 13 })).status).toBe(400);
    expect((await post({ startDate: shiftDays(today(), -400) })).status).toBe(400);
  });

  it("is private to the group", async () => {
    const { groupId, users } = await createGroup(app, "rec-private", ["Asha"]);
    const other = await createGroup(app, "rec-private-2", ["Zed"]);
    const res = await request(app)
      .get(`/api/groups/${groupId}/recurring`)
      .set("Cookie", other.users[0].cookie);
    expect(res.status).toBe(404);

    const created = await request(app)
      .post(`/api/groups/${groupId}/recurring`)
      .set("Cookie", users[0].cookie)
      .send(body(users));
    const cross = await request(app)
      .get(`/api/groups/${other.groupId}/recurring/${created.body.recurring.id}`)
      .set("Cookie", other.users[0].cookie);
    expect(cross.status).toBe(404);
  });
});

describe("expense dates (regression)", () => {
  it("rejects a date that doesn't exist, like 2026-02-30", async () => {
    const { groupId, users } = await createGroup(app, "rec-date-reg");
    const res = await request(app)
      .post(`/api/groups/${groupId}/expenses`)
      .set("Cookie", users[0].cookie)
      .send({
        description: "Ghost day",
        amount: 100,
        paidBy: users[0].user.id,
        date: "2026-02-30",
        splitType: "equal",
        participants: [{ userId: users[0].user.id }],
      });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("That date doesn't exist");
  });
});
