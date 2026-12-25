import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { env } from "../config/env.js";
import { SESSION_COOKIE_NAME } from "../config/constants.js";
import { getDb } from "../db/connection.js";
import { SessionRepository } from "../repositories/SessionRepository.js";
import { GroupMemberRepository } from "../repositories/GroupMemberRepository.js";
import { AuthService } from "../services/AuthService.js";
import { isForeignOrigin } from "../security/requestOrigin.js";
import { realtimeBus, type PublishedGroupEvent } from "./groupEvents.js";
import type { AuthenticatedUser } from "../types/domain.js";

/** The one event name clients listen for. */
export const GROUP_EVENT = "group:activity";

// setTimeout overflows above ~24.8 days and fires immediately.
const MAX_TIMER_MS = 2_147_483_647;

interface SocketData {
  user: AuthenticatedUser;
  sessionId: string;
}

const userRoom = (userId: string) => `user:${userId}`;
const sessionRoom = (sessionId: string) => `session:${sessionId}`;

/** Reads one cookie from a raw Cookie header. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const raw = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return undefined;
}

/**
 * Who should hear about an event: everyone who is a member of the group
 * right now (looked up at delivery time, after the write committed),
 * plus anyone the publisher named in alsoNotify. Exported for tests.
 */
export function recipientsFor(published: PublishedGroupEvent): string[] {
  const members = new GroupMemberRepository(getDb())
    .listForGroup(published.event.groupId)
    .map((m) => m.userId);
  return [...new Set([...members, ...(published.alsoNotify ?? [])])];
}

/**
 * Attaches Socket.IO to the HTTP server.
 *
 * Design decisions (Phase 11):
 * - Auth reuses the existing httpOnly session cookie. The handshake is
 *   rejected without a valid session, exactly like requireAuth.
 * - Every socket joins a private room per user. Events are fanned out
 *   to the user rooms of the group's *current* members, so there's no
 *   client-side "subscribe to group X" call that would need its own
 *   membership check, and a removed member stops receiving events the
 *   moment they're removed.
 * - Logging out disconnects every socket opened with that session, and
 *   a socket is dropped when its session expires, so a stale tab can't
 *   keep listening.
 */
export function attachRealtime(httpServer: HttpServer): Server {
  const io = new Server<Record<string, never>, Record<string, never>, Record<string, never>, SocketData>(
    httpServer,
    {
      cors: { origin: env.CLIENT_ORIGIN, credentials: true },
      // CORS doesn't apply to WebSockets, so without this another website
      // could open a connection with a visitor's cookie and read their
      // group activity.
      allowRequest: (req, callback) => callback(null, !isForeignOrigin(req.headers)),
      // Nothing is ever sent from client to server, so keep messages tiny.
      maxHttpBufferSize: 1e4,
    }
  );

  io.use((socket, next) => {
    const sessionId = readCookie(socket.handshake.headers.cookie, SESSION_COOKIE_NAME);
    if (!sessionId) {
      next(new Error("Not authenticated"));
      return;
    }
    const db = getDb();
    const user = new AuthService(db).resolveSession(sessionId);
    const session = new SessionRepository(db).findValid(sessionId);
    if (!user || !session) {
      next(new Error("Session expired or invalid"));
      return;
    }
    socket.data.user = user;
    socket.data.sessionId = sessionId;

    const msLeft = new Date(session.expires_at).getTime() - Date.now();
    const timer = setTimeout(() => socket.disconnect(true), Math.min(msLeft, MAX_TIMER_MS));
    socket.once("disconnect", () => clearTimeout(timer));
    next();
  });

  io.on("connection", (socket: Socket) => {
    const data = socket.data as SocketData;
    void socket.join([userRoom(data.user.id), sessionRoom(data.sessionId)]);
  });

  const offGroup = realtimeBus.onGroupEvent((published) => {
    const rooms = recipientsFor(published).map(userRoom);
    if (rooms.length > 0) io.to(rooms).emit(GROUP_EVENT, published.event);
  });

  const offSession = realtimeBus.onSessionEnded((sessionId) => {
    io.in(sessionRoom(sessionId)).disconnectSockets(true);
  });

  httpServer.once("close", () => {
    offGroup();
    offSession();
  });

  return io;
}
