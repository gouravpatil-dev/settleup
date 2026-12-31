import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { createApp } from "../app.js";
import { closeDb, getDb } from "../db/connection.js";
import { runMigrations } from "../db/migrate.js";
import { addEqualExpense, createGroup, registerUser, type TestUser } from "../test-utils/groupFixtures.js";

let app: Express;
beforeAll(() => {
  runMigrations(getDb());
  app = createApp();
});
afterAll(() => closeDb());

type Method = "get" | "post" | "put" | "patch" | "delete";
const call = (method: Method, path: string, as: TestUser, body?: object) =>
  request(app)[method](`/api/groups/${path}`).set("Cookie", as.cookie).send(body);

const activity = async (groupId: string, as: TestUser, query = "") =>
  (await call("get", `${groupId}/activity${query}`, as).expect(200)).body;

describe("group activity history", () => {
  it("keeps who did what, newest first, with what an edit changed", async () => {
    const { groupId, users } = await createGroup(app, "act-main", ["Owner", "Bea"]);
    const [owner, bea] = users;
    const expense = await addEqualExpense(app, groupId, bea, users, { description: "Diner", amount: 1000 });
    const edit = {
      description: "Dinner",
      amount: 1200,
      paidBy: bea.user.id,
      date: "2026-03-01",
      splitType: "equal",
      participants: users.map((u) => ({ userId: u.user.id })),
    };
    await call("put", `${groupId}/expenses/${expense.id}`, bea, edit).expect(200);
    await call("put", `${groupId}/expenses/${expense.id}`, bea, { ...edit, category: "Food" }).expect(200);
    await call("patch", groupId, owner, { name: "New name" }).expect(200);
    await call("patch", groupId, owner, { name: "New name" }).expect(200); // no change, no entry
    await call("delete", `${groupId}/expenses/${expense.id}`, owner).expect(204);

    const { activity: list, hasMore } = await activity(groupId, bea);
    expect(hasMore).toBe(false);
    expect(list.map((e: { type: string; actor: { name: string } }) => [e.type, e.actor.name])).toEqual([
      ["expense.deleted", "Owner"],
      ["group.renamed", "Owner"],
      ["expense.updated", "Bea"],
      ["expense.updated", "Bea"],
      ["expense.created", "Bea"],
      ["member.added", "Owner"],
    ]);
    expect(list[1]).toMatchObject({ groupName: "New name", previousName: "act-main group" });
    expect(list[2].before).toEqual({});
    expect(list[3].before).toEqual({ description: "Diner", amount: 1000 });
  });

  it("limits the list and says when there's more", async () => {
    const { groupId, users } = await createGroup(app, "act-limit");
    const page = await activity(groupId, users[0], "?limit=1");
    expect(page.activity).toHaveLength(1);
    expect(page.activity[0].member.name).toBe("Cy");
    expect(page.hasMore).toBe(true);
    expect((await activity(groupId, users[0], "?limit=2")).hasMore).toBe(false);
    expect((await activity(groupId, users[0], "?limit=junk")).activity).toHaveLength(2);
  });

  it("is only for members, and goes when the group is deleted", async () => {
    const { groupId, users } = await createGroup(app, "act-private");
    const outsider = await registerUser(app, "act-outsider@example.com", "Out");
    expect((await call("get", `${groupId}/activity`, outsider)).status).toBe(404);
    expect((await request(app).get(`/api/groups/${groupId}/activity`)).status).toBe(401);

    await call("delete", groupId, users[0]).expect(204);
    const left = getDb().prepare("SELECT COUNT(*) AS c FROM group_activity WHERE group_id = ?").get(groupId);
    expect(left).toEqual({ c: 0 });
  });

  it("includes recurring expenses the schedule added", async () => {
    const { groupId, users } = await createGroup(app, "act-recurring", ["Owner", "Bea"]);
    await call("post", `${groupId}/recurring`, users[1], {
      description: "Rent",
      amount: 5000,
      paidBy: users[1].user.id,
      frequency: "monthly",
      startDate: "2099-01-01",
      splitType: "equal",
      participants: users.map((u) => ({ userId: u.user.id })),
    }).expect(201);
    // Make it due, then let any request to the group trigger it.
    getDb().prepare("UPDATE recurring_expenses SET next_date = '2026-01-01' WHERE group_id = ?").run(groupId);
    const { activity: list } = await activity(groupId, users[0]);
    expect(list[0]).toMatchObject({ type: "expense.created", actor: { name: "Bea" }, expense: { description: "Rent" } });
  });
});

describe("leaving a group", () => {
  it("lets a settled member leave, keeping the invite link working", async () => {
    const { groupId, users } = await createGroup(app, "leave-ok");
    const [owner, bea, cy] = users;
    const { token } = (await call("post", `${groupId}/invite`, owner).expect(201)).body.invite;

    expect((await call("delete", `${groupId}/members/${cy.user.id}`, bea)).status).toBe(403);
    await call("delete", `${groupId}/members/${bea.user.id}`, bea).expect(204);
    expect((await call("get", groupId, bea)).status).toBe(404);
    expect((await activity(groupId, owner)).activity[0]).toMatchObject({
      type: "member.left",
      actor: { name: "Bea" },
    });
    expect((await request(app).get(`/api/invites/${token}`)).status).toBe(200);
  });

  it("refuses while they owe money, and for the only owner", async () => {
    const { groupId, users } = await createGroup(app, "leave-no", ["Owner", "Bea"]);
    const [owner, bea] = users;
    await addEqualExpense(app, groupId, owner, users, { description: "Tea", amount: 100 });
    const res = await call("delete", `${groupId}/members/${bea.user.id}`, bea);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/Settle up before leaving/);
    expect((await call("delete", `${groupId}/members/${owner.user.id}`, owner)).status).toBe(403);
  });

  it("doesn't let a payment be undone after either person has left", async () => {
    const { groupId, users } = await createGroup(app, "leave-undo", ["Owner", "Bea"]);
    const [owner, bea] = users;
    await addEqualExpense(app, groupId, owner, users, { description: "Tea", amount: 100 });
    const paid = await call("post", `${groupId}/settlements`, bea, {
      fromUserId: bea.user.id,
      toUserId: owner.user.id,
      amount: 50,
      date: "2026-03-02",
    }).expect(201);
    await call("delete", `${groupId}/members/${bea.user.id}`, bea).expect(204);

    const undo = () => call("delete", `${groupId}/settlements/${paid.body.settlement.id}`, owner);
    const res = await undo();
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/Bea has left the group/);

    await call("post", `${groupId}/members`, owner, { email: bea.user.email }).expect(201);
    expect((await undo()).status).toBe(204);
  });
});

describe("stricter input", () => {
  it("rejects payment dates that don't exist", async () => {
    const { groupId, users } = await createGroup(app, "strict-date", ["Owner", "Bea"]);
    const pay = (date: string) =>
      call("post", `${groupId}/settlements`, users[0], {
        fromUserId: users[1].user.id,
        toUserId: users[0].user.id,
        amount: 50,
        date,
      });
    expect((await pay("2026-02-30")).status).toBe(400);
    expect((await pay("2026-02-28")).status).toBe(201);
  });

  it("only takes rupees, but lets an old expense keep its currency", async () => {
    const { groupId, users } = await createGroup(app, "strict-currency", ["Owner", "Bea"]);
    const body = (currency?: string) => ({
      description: "Taxi",
      amount: 100,
      currency,
      paidBy: users[0].user.id,
      date: "2026-03-01",
      splitType: "equal",
      participants: users.map((u) => ({ userId: u.user.id })),
    });
    const add = (currency?: string) => call("post", `${groupId}/expenses`, users[0], body(currency));
    expect((await add("USD")).status).toBe(400);
    const { id } = (await add("inr").expect(201)).body.expense;

    const path = `${groupId}/expenses/${id}`;
    expect((await call("put", path, users[0], body("USD"))).status).toBe(400);
    getDb().prepare("UPDATE expenses SET currency = 'USD' WHERE id = ?").run(id);
    expect((await call("put", path, users[0], body("USD"))).body.expense.currency).toBe("USD");
    expect((await call("put", path, users[0], body("EUR"))).status).toBe(400);
    expect((await call("put", path, users[0], body("INR"))).body.expense.currency).toBe("INR");
  });
});
