import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { createApp } from "../app.js";
import { env } from "../config/env.js";
import { closeDb, getDb } from "../db/connection.js";
import { runMigrations } from "../db/migrate.js";
import { registerUser, type TestUser } from "../test-utils/groupFixtures.js";

let app: Express;
let user: TestUser;

beforeAll(async () => {
  runMigrations(getDb());
  app = createApp();
  user = await registerUser(app, "csrf@example.com", "Asha");
});
afterAll(() => closeDb());

function createGroup(headers: Record<string, string>) {
  return request(app)
    .post("/api/groups")
    .set("Cookie", user.cookie)
    .set(headers)
    .send({ name: "Trip" });
}

async function groupCount() {
  const res = await request(app).get("/api/groups").set("Cookie", user.cookie);
  return res.body.groups.length as number;
}

describe("CSRF protection", () => {
  it("accepts a change from the app's own origin", async () => {
    expect((await createGroup({ Origin: env.CLIENT_ORIGIN })).status).toBe(201);
  });

  it.each([
    ["another website", { Origin: "https://evil.example" }],
    ["a lookalike of the app's origin", { Origin: `${env.CLIENT_ORIGIN}.evil.example` }],
    ["an opaque origin", { Origin: "null" }],
    ["another site, when Origin is missing", { "Sec-Fetch-Site": "cross-site" }],
    ["a sibling subdomain, when Origin is missing", { "Sec-Fetch-Site": "same-site" }],
  ])("refuses a change from %s, and nothing is saved", async (_name, headers) => {
    const before = await groupCount();
    const res = await createGroup(headers);
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/didn't come from the SettleUp app/);
    expect(await groupCount()).toBe(before);
  });

  it.each(["put", "patch", "delete"] as const)("covers %s", async (method) => {
    const res = await request(app)
      [method]("/api/groups/anything")
      .set("Cookie", user.cookie)
      .set("Origin", "https://evil.example");
    expect(res.status).toBe(403);
  });

  it("covers login, so nobody can be signed in to someone else's account", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", "https://evil.example")
      .send({ email: "csrf@example.com", password: "correct-horse-battery" });
    expect(res.status).toBe(403);
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("covers logout, and the session survives", async () => {
    const res = await request(app)
      .post("/api/auth/logout")
      .set("Cookie", user.cookie)
      .set("Origin", "https://evil.example");
    expect(res.status).toBe(403);
    expect((await request(app).get("/api/auth/me").set("Cookie", user.cookie)).status).toBe(200);
  });

  it("leaves reads alone (CORS already stops other sites seeing the answer)", async () => {
    const res = await request(app)
      .get("/api/groups")
      .set("Cookie", user.cookie)
      .set("Origin", "https://evil.example");
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe(env.CLIENT_ORIGIN);
  });
});
