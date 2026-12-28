import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { closeDb, getDb } from "../db/connection.js";
import { runMigrations } from "../db/migrate.js";
import { realtimeBus, type GroupActivityEvent } from "../realtime/groupEvents.js";
import { INVITE_TTL_MS } from "../services/GroupService.js";
import { createGroup, registerUser, type TestUser } from "../test-utils/groupFixtures.js";

const app = createApp();

beforeAll(() => runMigrations(getDb()));
afterEach(() => {
  vi.useRealTimers();
});
afterAll(() => closeDb());

const invite = (method: "get" | "post" | "delete", groupId: string, user: TestUser) =>
  request(app)[method](`/api/groups/${groupId}/invite`).set("Cookie", user.cookie);

const accept = (token: string, user: TestUser) =>
  request(app).post(`/api/invites/${token}/accept`).set("Cookie", user.cookie);

async function groupWithLink(prefix: string) {
  const { groupId, users } = await createGroup(app, prefix, ["Owner", "Bea"]);
  const res = await invite("post", groupId, users[0]);
  expect(res.status).toBe(201);
  return { groupId, owner: users[0], bea: users[1], token: res.body.invite.token as string };
}

describe("managing a group's invite link", () => {
  it("shows the owner the same link again until it's replaced", async () => {
    const { groupId, users } = await createGroup(app, "inv-manage", ["Owner"]);
    expect((await invite("get", groupId, users[0])).body.invite).toBeNull();
    const first = (await invite("post", groupId, users[0])).body.invite;
    expect((await invite("get", groupId, users[0])).body.invite).toEqual(first);

    const second = (await invite("post", groupId, users[0])).body.invite;
    expect(second.token).not.toBe(first.token);
    expect((await request(app).get(`/api/invites/${first.token}`)).status).toBe(404);
    expect((await request(app).get(`/api/invites/${second.token}`)).status).toBe(200);
  });

  it("is only for the owner", async () => {
    const { groupId, bea } = await groupWithLink("inv-owner");
    const outsider = await registerUser(app, "inv-outsider@example.com", "Out");
    for (const method of ["get", "post", "delete"] as const) {
      expect((await invite(method, groupId, bea)).status).toBe(403);
      expect((await invite(method, groupId, outsider)).status).toBe(404);
      expect((await request(app)[method](`/api/groups/${groupId}/invite`)).status).toBe(401);
    }
  });

  it("stops working once turned off, expired, or the group is deleted", async () => {
    const off = await groupWithLink("inv-off");
    expect((await invite("delete", off.groupId, off.owner)).status).toBe(204);
    expect((await accept(off.token, off.bea)).status).toBe(404);

    const deleted = await groupWithLink("inv-deleted");
    await request(app).delete(`/api/groups/${deleted.groupId}`).set("Cookie", deleted.owner.cookie);
    expect((await request(app).get(`/api/invites/${deleted.token}`)).status).toBe(404);

    const old = await groupWithLink("inv-old");
    // Later than the link's expiry; logged-in calls would find their session expired too.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + INVITE_TTL_MS + 1000 });
    const res = await request(app).get(`/api/invites/${old.token}`);
    expect(res.status).toBe(404);
    expect(res.body.error.message).toMatch(/expired or been turned off/);
  });
});

describe("using an invite link", () => {
  it("shows a visitor what the group is, and nothing more", async () => {
    const { token } = await groupWithLink("inv-preview");
    const res = await request(app).get(`/api/invites/${token}`);
    expect(res.body.invite).toEqual({
      groupName: "inv-preview group",
      invitedBy: "Owner",
      memberCount: 2,
      expiresAt: expect.any(String),
    });
  });

  it("adds a logged-in person once, as a member, and tells the group", async () => {
    const { groupId, token, owner } = await groupWithLink("inv-join");
    const dev = await registerUser(app, "inv-dev@example.com", "Dev");
    const events: GroupActivityEvent[] = [];
    const off = realtimeBus.onGroupEvent(({ event }) => events.push(event));

    expect((await request(app).post(`/api/invites/${token}/accept`)).status).toBe(401);
    const first = await accept(token, dev);
    expect(first.body).toMatchObject({ joined: true, group: { id: groupId } });
    expect((await accept(token, dev)).body.joined).toBe(false);
    off();

    expect(events.map((e) => [e.type, e.actor.name])).toEqual([["member.joined", "Dev"]]);
    const { body } = await request(app).get(`/api/groups/${groupId}/members`).set("Cookie", owner.cookie);
    expect(body.members.filter((m: { name: string }) => m.name === "Dev")).toMatchObject([
      { role: "member" },
    ]);
  });

  it("doesn't let a removed member back in with the old link", async () => {
    const { groupId, token, owner, bea } = await groupWithLink("inv-removed");
    await request(app)
      .delete(`/api/groups/${groupId}/members/${bea.user.id}`)
      .set("Cookie", owner.cookie)
      .expect(204);
    expect((await accept(token, bea)).status).toBe(404);
    expect((await invite("get", groupId, owner)).body.invite).toBeNull();
  });
});
