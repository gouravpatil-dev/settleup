import { createContext } from "react";
import type { GroupActivityEvent } from "../types";

/**
 * off: logged out, or the server ended the connection (logout elsewhere).
 * connecting: first attempt in progress. live: connected.
 * reconnecting: the connection dropped and is being retried.
 */
export type LiveStatus = "off" | "connecting" | "live" | "reconnecting";

/**
 * "resync" is sent after a dropped connection comes back: events may
 * have been missed while offline, so pages should refetch everything.
 */
export type LiveSignal = { kind: "event"; event: GroupActivityEvent } | { kind: "resync" };

export type LiveListener = (signal: LiveSignal) => void;

export interface RealtimeContextValue {
  status: LiveStatus;
  /** Returns an unsubscribe function. */
  subscribe: (listener: LiveListener) => () => void;
}

export const RealtimeContext = createContext<RealtimeContextValue | undefined>(undefined);
