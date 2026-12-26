import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { createApp } from "../app.js";
import { env } from "../config/env.js";
import { closeDb, getDb } from "../db/connection.js";
import { runMigrations } from "../db/migrate.js";
import { registerUser } from "../test-utils/groupFixtures.js";
import { RATE_LIMITS } from "./rateLimits.js";

const PASSWORD = "correct-horse-battery";
let app: Express;

beforeAll(async () => {
  runMigrations(getDb());
  await registerUser(createApp(), "asha@example.com", "Asha");
  await registerUser(createApp(), "bea@example.com", "Bea");
});
// A new app per test, so counts start from zero.
beforeEach(() => {
  app = createApp({ rateLimiting: true });
});
afterAll(() => closeDb());

const login = (email: string, password: string) =>
  request(app).post("/api/auth/login").send({ email, password });

async function failLogins(email: string, times: number) {
  for (let i = 0; i < times; i++) expect((await login(email, "wrong")).status).toBe(401);
}

describe("login limit", () => {
  const { limit } = RATE_LIMITS.loginPerAccount;

  it("blocks after too many wrong passwords, even with the right one", async () => {
    await failLogins("asha@example.com", limit);
    const res = await login("asha@example.com", PASSWORD).set("Origin", env.CLIENT_ORIGIN);
    expect(res.status).toBe(429);
    expect(res.body.error.message).toBe(
      "Too many failed login attempts. Please try again in 15 minutes."
    );
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    // Without this header the browser would hide the message from the app.
    expect(res.headers["access-control-allow-origin"]).toBe(env.CLIENT_ORIGIN);
  });

  it("can't be dodged by changing the email's case or spacing", async () => {
    await failLogins("asha@example.com", limit);
    expect((await login("  ASHA@Example.com ", "wrong")).status).toBe(429);
  });

  it("doesn't lock out other accounts on the same network", async () => {
    await failLogins("asha@example.com", limit);
    expect((await login("bea@example.com", PASSWORD)).status).toBe(200);
  });

  it("doesn't count successful logins or malformed requests", async () => {
    for (let i = 0; i < limit + 2; i++) {
      expect((await login("bea@example.com", PASSWORD)).status).toBe(200);
      expect((await login("bea@example.com", "")).status).toBe(400);
    }
    await failLogins("bea@example.com", 1);
  });

  it("stops one address trying many accounts", async () => {
    for (let i = 0; i < RATE_LIMITS.loginPerIp.limit; i++) {
      await failLogins(`guess-${i}@example.com`, 1);
    }
    expect((await login("fresh@example.com", "wrong")).status).toBe(429);
  });

  it("isn't used up by logins forged from another website", async () => {
    for (let i = 0; i < limit + 1; i++) {
      const res = await login("asha@example.com", "wrong").set("Origin", "https://evil.example");
      expect(res.status).toBe(403);
    }
    expect((await login("asha@example.com", PASSWORD)).status).toBe(200);
  });
});

describe("sign-up limit", () => {
  it("counts attempts that reveal whether an email is registered, not form mistakes", async () => {
    const register = (email: string) =>
      request(app).post("/api/auth/register").send({ email, name: "X", password: PASSWORD });
    for (let i = 0; i < RATE_LIMITS.register.limit; i++) {
      expect((await register("not-an-email")).status).toBe(400);
      expect((await register("asha@example.com")).status).toBe(409);
    }
    expect((await register("new@example.com")).status).toBe(429);
  });
});

describe("general limits", () => {
  it("limits the public algorithm demo", async () => {
    const run = () =>
      request(app)
        .post("/api/algorithm/optimize")
        .send({ balances: [{ id: "A", balance: 5 }, { id: "B", balance: -5 }] });
    for (let i = 0; i < RATE_LIMITS.algorithm.limit; i++) expect((await run()).status).toBe(200);
    expect((await run()).status).toBe(429);
  });

  it("limits the whole API but never the health check", async () => {
    for (let i = 0; i < RATE_LIMITS.api.limit; i++) await request(app).get("/api/auth/me");
    const res = await request(app).get("/api/auth/me");
    expect(res.status).toBe(429);
    expect(res.body.error.message).toBe("Too many requests. Please try again in a minute.");
    expect((await request(app).get("/api/health")).status).toBe(200);
  });
});

describe("behind a proxy", () => {
  const hops = env.TRUST_PROXY_HOPS;
  const loginFrom = (forwardedFor: string) =>
    login("asha@example.com", "wrong").set("X-Forwarded-For", forwardedFor);

  it("counts each visitor separately, and ignores an address the visitor made up", async () => {
    env.TRUST_PROXY_HOPS = 1;
    try {
      app = createApp({ rateLimiting: true });
    } finally {
      env.TRUST_PROXY_HOPS = hops;
    }
    // The proxy appends the real address; anything before it is the visitor's claim.
    for (let i = 0; i < RATE_LIMITS.loginPerAccount.limit; i++) {
      expect((await loginFrom(`10.9.9.${i}, 203.0.113.1`)).status).toBe(401);
    }
    expect((await loginFrom("10.9.9.99, 203.0.113.1")).status).toBe(429);
    expect((await loginFrom("203.0.113.2")).status).toBe(401);
  });
});
