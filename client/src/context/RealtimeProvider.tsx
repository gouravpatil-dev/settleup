import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../hooks/useToast";
import { createRealtimeSocket, GROUP_EVENT } from "../services/realtime";
import { describeActivity } from "../utils/activity";
import type { GroupActivityEvent } from "../types";
import {
  RealtimeContext,
  type LiveListener,
  type LiveSignal,
  type LiveStatus,
} from "./realtimeContext";

// Enough to catch a duplicate delivery after a reconnect.
const SEEN_LIMIT = 200;

/**
 * Phase 11: one Socket.IO connection per logged-in tab.
 *
 * Connects when someone logs in and disconnects on logout. Every group
 * event goes to the pages that subscribed (they refetch), and changes
 * made by *other* people also show a toast. Your own changes don't,
 * because the page you made them on already confirmed them.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user, loginCount } = useAuth();
  const toast = useToast();
  const userId = user?.id;
  // Status is remembered per user, so logging in as someone else starts
  // from "connecting" instead of showing the previous user's state.
  const [conn, setConn] = useState<{ userId: string; status: LiveStatus } | null>(null);
  const status: LiveStatus = !userId
    ? "off"
    : conn?.userId === userId
      ? conn.status
      : "connecting";
  const listeners = useRef(new Set<LiveListener>());

  // Read through a ref so a new toast object doesn't tear down and
  // reopen the connection.
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  const subscribe = useCallback((listener: LiveListener) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!userId) return;

    const socket = createRealtimeSocket();
    const seen: string[] = [];
    let connectedBefore = false;
    const notify = (signal: LiveSignal) => listeners.current.forEach((l) => l(signal));

    const setStatus = (next: LiveStatus) => setConn({ userId, status: next });

    socket.on("connect", () => {
      setStatus("live");
      if (connectedBefore) notify({ kind: "resync" });
      connectedBefore = true;
    });

    socket.on("disconnect", (reason: string) => {
      // The server only closes a socket itself on logout or session
      // expiry; socket.io won't retry those, so don't claim we are.
      setStatus(reason === "io server disconnect" ? "off" : "reconnecting");
    });

    socket.on("connect_error", () => {
      // socket.active is false when the server refused us (bad session);
      // true means it's a network problem and a retry is scheduled.
      setStatus(socket.active ? "reconnecting" : "off");
    });

    socket.on(GROUP_EVENT, (event: GroupActivityEvent) => {
      if (seen.includes(event.id)) return;
      seen.push(event.id);
      if (seen.length > SEEN_LIMIT) seen.shift();

      if (event.actor.id !== userId) {
        toastRef.current.info(describeActivity(event, userId));
      }
      notify({ kind: "event", event });
    });

    socket.connect();

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
    // loginCount: resetting your password while logged in ends the old
    // session and its connection, but userId stays the same.
  }, [userId, loginCount]);

  const value = useMemo(() => ({ status, subscribe }), [status, subscribe]);

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}
