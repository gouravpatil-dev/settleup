import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { env } from "../config/env.js";
import { closeDb, getDb } from "../db/connection.js";
import { runMigrations } from "../db/migrate.js";
import { mailer, type Email } from "../email/mailer.js";
import { RATE_LIMITS } from "../middleware/rateLimits.js";
import { realtimeBus } from "../realtime/groupEvents.js";
import { MAX_LIVE_RESETS, RESET_TTL_MS } from "../services/AuthService.js";
import { extractSessionCookie } from "../test-utils/cookies.js";
import { registerUser } from "../test-utils/groupFixtures.js";

const OLD = "correct-horse-battery";
const NEW = "a-brand-new-password";
const app = createApp();
let sent: Email[];

beforeAll(() => runMigrations(getDb()));
beforeEach(() => {
  sent = [];
  vi.spyOn(mailer, "send").mockImplementation(async (email) => {
    sent.push(email);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
afterAll(() => closeDb());

const forgot = (email: string) => request(app).post("/api/auth/forgot-password").send({ email });
const reset = (token: string, password = NEW) =>
  request(app).post("/api/auth/reset-password").send({ token, password });
const login = (email: string, password: string) =>
  request(app).post("/api/auth/login").send({ email, password });
const me = (cookie: string) => request(app).get("/api/auth/me").set("Cookie", cookie);
const tokenIn = (email: Email) => /#token=(\S+)/.exec(email.text)![1];

async function requestToken(email: string) {
  await forgot(email).expect(202);
  return tokenIn(sent.at(-1)!);
}

describe("asking for a reset link", () => {
  it("emails a link to the app, whatever the capitals in the address", async () => {
    await registerUser(app, "pr-ask@example.com", "Asha");
    await forgot(" PR-Ask@Example.com ").set("Host", "evil.example").expect(202);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual({ email: "pr-ask@example.com", name: "Asha" });
    expect(sent[0].text).toContain(`${env.CLIENT_ORIGIN}/reset-password#token=`);
  });

  it("answers the same for an unknown address, without sending anything", async () => {
    await registerUser(app, "pr-known@example.com", "Known");
    const known = await forgot("pr-known@example.com");
    const unknown = await forgot("pr-nobody@example.com");
    expect([unknown.status, unknown.body]).toEqual([known.status, known.body]);
    expect(sent.map((e) => e.to.email)).toEqual(["pr-known@example.com"]);
  });

  it("stores only a hash of the token", async () => {
    await registerUser(app, "pr-hash@example.com", "Hash");
    const token = await requestToken("pr-hash@example.com");
    const rows = JSON.stringify(getDb().prepare("SELECT * FROM password_reset_tokens").all());
    expect(rows).not.toContain(token);
  });

  it("stops emailing an account that already has several unused links", async () => {
    await registerUser(app, "pr-flood@example.com", "Flood");
    for (let i = 0; i < MAX_LIVE_RESETS + 2; i++) await forgot("pr-flood@example.com").expect(202);
    expect(sent).toHaveLength(MAX_LIVE_RESETS);
  });

  it("still answers normally when the email can't be sent", async () => {
    await registerUser(app, "pr-fail@example.com", "Fail");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(mailer.send).mockRejectedValue(new Error("Brevo answered 401"));
    await forgot("pr-fail@example.com").expect(202);
    await vi.waitFor(() => expect(logged).toHaveBeenCalled());
  });

  it("limits requests per account and address, but not form mistakes", async () => {
    const limited = createApp({ rateLimiting: true });
    const ask = (email: string) =>
      request(limited).post("/api/auth/forgot-password").send({ email });
    for (let i = 0; i < RATE_LIMITS.forgotPerAccount.limit; i++) {
      expect((await ask("oops")).status).toBe(400);
      expect((await ask("pr-limit@example.com")).status).toBe(202);
    }
    expect((await ask("pr-limit@example.com")).status).toBe(429);
    expect((await ask("pr-other@example.com")).status).toBe(202);
  });
});

describe("choosing a new password", () => {
  it("changes it, ends every old session and logs this visitor in", async () => {
    const email = "pr-reset@example.com";
    const { cookie: oldCookie } = await registerUser(app, email, "Reset");
    const bystander = await registerUser(app, "pr-bystander@example.com", "By");
    const ended: string[] = [];
    const off = realtimeBus.onSessionEnded((id) => ended.push(id));

    const res = await reset(await requestToken(email)).expect(200);
    off();

    expect(res.body.user).toMatchObject({ email });
    expect((await me(extractSessionCookie(res))).status).toBe(200);
    expect((await me(oldCookie)).status).toBe(401);
    expect((await me(bystander.cookie)).status).toBe(200);
    // Open live connections are closed too.
    expect(ended).toEqual([oldCookie.replace("sid=", "")]);
    expect((await login(email, OLD)).status).toBe(401);
    expect((await login(email, NEW)).status).toBe(200);
  });

  it("works once, and cancels the account's other links", async () => {
    const email = "pr-once@example.com";
    await registerUser(app, email, "Once");
    const first = await requestToken(email);
    const second = await requestToken(email);
    await reset(second).expect(200);
    for (const token of [first, second]) {
      const res = await reset(token, "yet-another-password");
      expect(res.status).toBe(410);
      expect(res.body.error.message).toMatch(/expired or was already used/);
    }
    expect((await login(email, NEW)).status).toBe(200);
  });

  it("lets only one of two simultaneous uses win", async () => {
    const email = "pr-race@example.com";
    await registerUser(app, email, "Race");
    const token = await requestToken(email);
    const statuses = (await Promise.all([reset(token), reset(token)])).map((r) => r.status);
    expect(statuses.sort()).toEqual([200, 410]);
  });

  it("keeps the link usable after a too-short password, and refuses it after an hour", async () => {
    const email = "pr-late@example.com";
    await registerUser(app, email, "Late");
    const token = await requestToken(email);
    expect((await reset(token, "short")).status).toBe(400);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + RESET_TTL_MS + 1000 });
    expect((await reset(token)).status).toBe(410);
    expect((await reset("made-up")).status).toBe(410);
  });
});

describe("mailer", () => {
  const original = { ...env };
  const email: Email = { to: { email: "a@example.com", name: "A" }, subject: "Hi", text: "Body" };
  beforeEach(() => vi.mocked(mailer.send).mockRestore());
  afterEach(() => {
    Object.assign(env, original);
  });

  it("prints to the terminal without email set up", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await mailer.send(email);
    expect(mailer.delivery()).toBe("log");
    expect(log.mock.calls[0][0]).toContain("Body");
  });

  it("turns reset off in production without email, rather than logging links", async () => {
    env.NODE_ENV = "production";
    const res = await forgot("pr-known@example.com");
    expect(res.status).toBe(503);
    expect(res.body.error.message).toMatch(/email isn't set up/);
    await expect(mailer.send(email)).rejects.toThrow();
  });

  it("sends through Brevo when set up, and reports a refusal", async () => {
    Object.assign(env, { BREVO_API_KEY: "key", MAIL_FROM: "app@example.com" });
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    await mailer.send(email);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(init.headers["api-key"]).toBe("key");
    expect(JSON.parse(init.body)).toEqual({
      sender: { name: "SettleUp", email: "app@example.com" },
      to: [email.to],
      subject: "Hi",
      textContent: "Body",
    });

    fetchMock.mockResolvedValue(new Response("bad key", { status: 401 }));
    await expect(mailer.send(email)).rejects.toThrow("Brevo answered 401: bad key");
  });
});
