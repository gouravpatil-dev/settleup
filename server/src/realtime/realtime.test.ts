import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { io as connectClient, type Socket as ClientSocket } from "socket.io-client";
import { createApp } from "../app.js";
import { env } from "../config/env.js";
import { getDb, closeDb } from "../db/connection.js";
import { runMigrations } from "../db/migrate.js";
import { extractSessionCookie } from "../test-utils/cookies.js";
import { attachRealtime, GROUP_EVENT, readCookie } from "./socketServer.js";
import { realtimeBus, type GroupActivityEvent } from "./groupEvents.js";

let server: HttpServer;
let url: string;
const sockets: ClientSocket[] = [];

beforeAll(async () => {
  runMigrations(getDb());
  server = createServer(createApp());
  attachRealtime(server);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  url = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  while (sockets.length) sockets.pop()!.disconnect();
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  closeDb();
});

let seq = 0;
async function registerUser(name: string) {
  const res = await request(server)
    .post("/api/auth/register")
    .send({ email: `rt-${++seq}-${Date.now()}@example.com`, name, password: "correct-horse-battery" });
  return { cookie: extractSessionCookie(res), user: res.body.user as { id: string; name: string; email: string } };
}

/** Connects a socket and records every group event it receives. */
async function connect(cookie: string) {
  const socket = connectClient(url, {
    transports: ["websocket"],
    extraHeaders: { cookie },
    reconnection: false,
    forceNew: true,
  });
  sockets.push(socket);
  const events: GroupActivityEvent[] = [];
  socket.on(GROUP_EVENT, (e: GroupActivityEvent) => events.push(e));
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", () => resolve());
    socket.once("connect_error", reject);
  });
  return { socket, events };
}

async function connectError(cookie?: string): Promise<string> {
  const socket = connectClient(url, {
    transports: ["websocket"],
    extraHeaders: cookie ? { cookie } : {},
    reconnection: false,
    forceNew: true,
  });
  sockets.push(socket);
  return new Promise((resolve, reject) => {
    socket.once("connect", () => reject(new Error("should not connect")));
    socket.once("connect_error", (err) => resolve(err.message));
  });
}

/** Waits until events matching `pred` arrive, or fails after 2s. */
async function waitFor(events: GroupActivityEvent[], pred: (e: GroupActivityEvent) => boolean) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const hit = events.find(pred);
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("event never arrived");
}

const settle = () => new Promise((r) => setTimeout(r, 150));

async function createGroup(owner: { cookie: string }, name = "Live group") {
  const res = await request(server).post("/api/groups").set("Cookie", owner.cookie).send({ name });
  return res.body.group as { id: string; name: string };
}

async function addMember(groupId: string, owner: { cookie: string }, email: string) {
  return request(server)
    .post(`/api/groups/${groupId}/members`)
    .set("Cookie", owner.cookie)
    .send({ email });
}

function equalExpense(paidBy: string, userIds: string[], amount = 120000, description = "Dinner") {
  return {
    description,
    amount,
    paidBy,
    date: "2026-12-01",
    splitType: "equal",
    participants: userIds.map((userId) => ({ userId })),
  };
}

describe("readCookie", () => {
  it("finds a cookie among others and decodes it", () => {
    expect(readCookie("a=1; sid=abc%20def; b=2", "sid")).toBe("abc def");
  });

  it("does not match a cookie whose name only ends with the one asked for", () => {
    expect(readCookie("xsid=nope", "sid")).toBeUndefined();
  });

  it("handles a missing header and malformed encoding", () => {
    expect(readCookie(undefined, "sid")).toBeUndefined();
    expect(readCookie("sid=%E0%A4%A", "sid")).toBe("%E0%A4%A");
  });
});

describe("socket handshake", () => {
  it("refuses a connection opened by another website, even with a valid session", async () => {
    const { cookie } = await registerUser("Asha");
    const open = (origin: string) => {
      const socket = connectClient(url, {
        transports: ["websocket"],
        extraHeaders: { cookie, origin },
        reconnection: false,
        forceNew: true,
      });
      sockets.push(socket);
      return new Promise<string>((resolve) => {
        socket.once("connect", () => resolve("connected"));
        socket.once("connect_error", () => resolve("refused"));
      });
    };
    expect(await open("https://evil.example")).toBe("refused");
    expect(await open(env.CLIENT_ORIGIN)).toBe("connected");
  });

  it("rejects a connection with no session cookie", async () => {
    expect(await connectError()).toBe("Not authenticated");
  });

  it("rejects a connection with an unknown session", async () => {
    expect(await connectError("sid=not-a-real-session")).toBe("Session expired or invalid");
  });

  it("accepts a logged-in user", async () => {
    const alice = await registerUser("Alice");
    const { socket } = await connect(alice.cookie);
    expect(socket.connected).toBe(true);
  });
});

describe("group activity events", () => {
  it("tells every member about a new expense, but no one outside the group", async () => {
    const alice = await registerUser("Alice");
    const bob = await registerUser("Bob");
    const outsider = await registerUser("Mallory");
    const group = await createGroup(alice, "Goa trip");
    await addMember(group.id, alice, bob.user.email);

    const bobLive = await connect(bob.cookie);
    const aliceLive = await connect(alice.cookie);
    const outsiderLive = await connect(outsider.cookie);

    const res = await request(server)
      .post(`/api/groups/${group.id}/expenses`)
      .set("Cookie", alice.cookie)
      .send(equalExpense(alice.user.id, [alice.user.id, bob.user.id]));
    expect(res.status).toBe(201);

    const event = await waitFor(bobLive.events, (e) => e.type === "expense.created");
    expect(event).toMatchObject({
      groupId: group.id,
      groupName: "Goa trip",
      actor: { id: alice.user.id, name: "Alice" },
      expense: { id: res.body.expense.id, description: "Dinner", amount: 120000, currency: "INR" },
    });
    expect(event.id).toEqual(expect.any(String));
    // The actor's own tabs hear about it too (other tabs need to refresh).
    await waitFor(aliceLive.events, (e) => e.id === event.id);

    await settle();
    expect(outsiderLive.events).toHaveLength(0);
  });

  it("publishes nothing when the write fails", async () => {
    const alice = await registerUser("Alice");
    const outsider = await registerUser("Mallory");
    const group = await createGroup(alice);
    const aliceLive = await connect(alice.cookie);

    const res = await request(server)
      .post(`/api/groups/${group.id}/expenses`)
      .set("Cookie", outsider.cookie)
      .send(equalExpense(outsider.user.id, [outsider.user.id]));
    expect(res.status).toBe(404);

    await settle();
    expect(aliceLive.events).toHaveLength(0);
  });

  it("announces recorded and undone settlements with both names", async () => {
    const alice = await registerUser("Alice");
    const bob = await registerUser("Bob");
    const group = await createGroup(alice);
    await addMember(group.id, alice, bob.user.email);
    await request(server)
      .post(`/api/groups/${group.id}/expenses`)
      .set("Cookie", alice.cookie)
      .send(equalExpense(alice.user.id, [alice.user.id, bob.user.id], 1000));

    const aliceLive = await connect(alice.cookie);
    const rec = await request(server)
      .post(`/api/groups/${group.id}/settlements`)
      .set("Cookie", bob.cookie)
      .send({ fromUserId: bob.user.id, toUserId: alice.user.id, amount: 500, date: "2026-12-02" });
    expect(rec.status).toBe(201);

    const recorded = await waitFor(aliceLive.events, (e) => e.type === "settlement.recorded");
    expect(recorded.actor.name).toBe("Bob");
    expect(recorded.settlement).toEqual({
      id: rec.body.settlement.id,
      fromName: "Bob",
      toName: "Alice",
      amount: 500,
    });

    const del = await request(server)
      .delete(`/api/groups/${group.id}/settlements/${rec.body.settlement.id}`)
      .set("Cookie", bob.cookie);
    expect(del.status).toBe(204);
    const undone = await waitFor(aliceLive.events, (e) => e.type === "settlement.deleted");
    expect(undone.settlement).toMatchObject({ id: rec.body.settlement.id, amount: 500 });
  });

  it("tells someone they were added, so their group list can refresh", async () => {
    const alice = await registerUser("Alice");
    const bob = await registerUser("Bob");
    const group = await createGroup(alice, "Flatmates");
    const bobLive = await connect(bob.cookie);

    await addMember(group.id, alice, bob.user.email);
    const event = await waitFor(bobLive.events, (e) => e.type === "member.added");
    expect(event).toMatchObject({
      groupName: "Flatmates",
      member: { userId: bob.user.id, name: "Bob" },
    });
  });

  it("tells a removed member they were removed, then stops sending them anything", async () => {
    const alice = await registerUser("Alice");
    const bob = await registerUser("Bob");
    const group = await createGroup(alice);
    await addMember(group.id, alice, bob.user.email);
    const bobLive = await connect(bob.cookie);

    const res = await request(server)
      .delete(`/api/groups/${group.id}/members/${bob.user.id}`)
      .set("Cookie", alice.cookie);
    expect(res.status).toBe(204);
    const removed = await waitFor(bobLive.events, (e) => e.type === "member.removed");
    expect(removed.member).toEqual({ userId: bob.user.id, name: "Bob" });

    await request(server)
      .post(`/api/groups/${group.id}/expenses`)
      .set("Cookie", alice.cookie)
      .send(equalExpense(alice.user.id, [alice.user.id]));
    await settle();
    expect(bobLive.events.map((e) => e.type)).toEqual(["member.removed"]);
  });

  it("announces renames with the new name", async () => {
    const alice = await registerUser("Alice");
    const group = await createGroup(alice, "Old name");
    const aliceLive = await connect(alice.cookie);
    await request(server)
      .patch(`/api/groups/${group.id}`)
      .set("Cookie", alice.cookie)
      .send({ name: "New name" });
    const event = await waitFor(aliceLive.events, (e) => e.type === "group.renamed");
    expect(event.groupName).toBe("New name");
  });

  it("tells every former member when a group is deleted", async () => {
    const alice = await registerUser("Alice");
    const bob = await registerUser("Bob");
    const group = await createGroup(alice, "Short-lived");
    await addMember(group.id, alice, bob.user.email);
    const bobLive = await connect(bob.cookie);

    const res = await request(server).delete(`/api/groups/${group.id}`).set("Cookie", alice.cookie);
    expect(res.status).toBe(204);
    const event = await waitFor(bobLive.events, (e) => e.type === "group.deleted");
    expect(event).toMatchObject({ groupId: group.id, groupName: "Short-lived", actor: { name: "Alice" } });
  });

  it("never sends the internal recipient list to clients", async () => {
    const alice = await registerUser("Alice");
    const bob = await registerUser("Bob");
    const group = await createGroup(alice);
    await addMember(group.id, alice, bob.user.email);
    const bobLive = await connect(bob.cookie);
    await request(server).delete(`/api/groups/${group.id}/members/${bob.user.id}`).set("Cookie", alice.cookie);
    const event = await waitFor(bobLive.events, (e) => e.type === "member.removed");
    expect(event).not.toHaveProperty("alsoNotify");
  });

  it("still saves the write if publishing the event throws", async () => {
    const alice = await registerUser("Alice");
    const group = await createGroup(alice);
    const off = realtimeBus.onGroupEvent(() => {
      throw new Error("listener blew up");
    });
    try {
      const res = await request(server)
        .post(`/api/groups/${group.id}/expenses`)
        .set("Cookie", alice.cookie)
        .send(equalExpense(alice.user.id, [alice.user.id]));
      expect(res.status).toBe(201);
      const list = await request(server)
        .get(`/api/groups/${group.id}/expenses`)
        .set("Cookie", alice.cookie);
      expect(list.body.expenses).toHaveLength(1);
    } finally {
      off();
    }
  });
});

describe("session lifecycle", () => {
  it("disconnects a socket when its session logs out", async () => {
    const alice = await registerUser("Alice");
    const { socket } = await connect(alice.cookie);
    const disconnected = new Promise<string>((resolve) => socket.once("disconnect", resolve));

    await request(server).post("/api/auth/logout").set("Cookie", alice.cookie);
    expect(await disconnected).toBe("io server disconnect");
    // And the old cookie can't open a new one.
    expect(await connectError(alice.cookie)).toBe("Session expired or invalid");
  });

  it("only drops the session that logged out, not the user's other sessions", async () => {
    const alice = await registerUser("Alice");
    const login = await request(server)
      .post("/api/auth/login")
      .send({ email: alice.user.email, password: "correct-horse-battery" });
    const secondCookie = extractSessionCookie(login);
    const first = await connect(alice.cookie);
    const second = await connect(secondCookie);

    await request(server).post("/api/auth/logout").set("Cookie", alice.cookie);
    await settle();
    expect(first.socket.connected).toBe(false);
    expect(second.socket.connected).toBe(true);
  });
});
