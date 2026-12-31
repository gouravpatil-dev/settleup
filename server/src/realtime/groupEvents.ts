import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";

/**
 * Phase 11: real-time group activity.
 *
 * Routes publish a GroupActivityEvent here after a write has been
 * committed. The bus knows nothing about Socket.IO: the socket layer
 * (socketServer.ts) subscribes to it and decides who receives what.
 * Keeping the two apart means route tests don't need a socket server,
 * and the fan-out rules can be tested on their own.
 *
 * Events are notifications, not data sync. They carry just enough to
 * show "Bob added Dinner (₹1,200)" and to tell the client which group
 * changed. Clients then refetch over the normal REST endpoints, so the
 * authorization and maths stay in exactly one place.
 */

export type GroupActivityType =
  | "expense.created"
  | "settlement.recorded"
  | "settlement.deleted"
  | "member.added"
  | "member.removed"
  | "group.renamed"
  | "group.deleted"
  // Phase 12
  | "receipt.added"
  | "receipt.removed"
  | "recurring.created"
  | "recurring.updated"
  | "recurring.deleted"
  | "recurring.generated"
  // Phase 14
  | "rule.added"
  | "rule.removed"
  // Phase 16
  | "expense.updated"
  | "expense.deleted"
  // Phase 17: someone used an invite link (the actor is the new member).
  | "member.joined"
  // Someone left by themselves (the actor is the person who left).
  | "member.left";

export interface GroupActivityEvent {
  /** Unique per event, so clients can ignore a duplicate delivery. */
  id: string;
  type: GroupActivityType;
  groupId: string;
  groupName: string;
  actor: { id: string; name: string };
  at: string;
  expense?: { id: string; description: string; amount: number; currency: string };
  /** expense.updated: the old values of whichever of these the edit changed. */
  before?: { description?: string; amount?: number };
  settlement?: { id: string; fromName: string; toName: string; amount: number };
  member?: { userId: string; name: string };
  /** recurring.*: the schedule. For recurring.generated, how many expenses it just added. */
  recurring?: { id: string; description: string; amount: number; count?: number };
  rule?: { id: string; names: [string, string] };
  /** group.renamed: what the group was called before. */
  previousName?: string;
}

export interface PublishedGroupEvent {
  event: GroupActivityEvent;
  /**
   * People to notify on top of the group's current members, looked up
   * when the event is delivered. Used when someone is no longer a member
   * by then: the person just removed, or everyone in a deleted group.
   * Never sent to clients.
   */
  alsoNotify?: string[];
}

type GroupListener = (published: PublishedGroupEvent) => void;
type SessionListener = (sessionId: string) => void;

class RealtimeBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    // One listener per attached socket server; tests attach a few.
    this.emitter.setMaxListeners(50);
  }

  publishGroupEvent(
    input: Omit<GroupActivityEvent, "id" | "at">,
    alsoNotify?: string[]
  ): GroupActivityEvent {
    const event: GroupActivityEvent = { ...input, id: randomUUID(), at: new Date().toISOString() };
    this.emitter.emit("group", { event, alsoNotify } satisfies PublishedGroupEvent);
    return event;
  }

  onGroupEvent(listener: GroupListener): () => void {
    this.emitter.on("group", listener);
    return () => this.emitter.off("group", listener);
  }

  /** Logout: any socket opened with this session must be dropped. */
  publishSessionEnded(sessionId: string): void {
    this.emitter.emit("session-ended", sessionId);
  }

  onSessionEnded(listener: SessionListener): () => void {
    this.emitter.on("session-ended", listener);
    return () => this.emitter.off("session-ended", listener);
  }
}

export const realtimeBus = new RealtimeBus();
