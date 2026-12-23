import type { Request } from "express";
import { getDb } from "../db/connection.js";
import { GroupRepository } from "../repositories/GroupRepository.js";
import { realtimeBus, type GroupActivityEvent } from "./groupEvents.js";

type Details = Pick<GroupActivityEvent, "type"> &
  Partial<Pick<GroupActivityEvent, "expense" | "settlement" | "member" | "groupName" | "recurring" | "rule">>;

/**
 * Called by a route after its write succeeded. Fills in the actor from
 * the session and the group's current name, then hands the event to
 * the bus. Publishing is fire-and-forget: a notification problem must
 * never turn a successful write into an error response.
 */
export function publishActivity(
  req: Request,
  groupId: string,
  details: Details,
  alsoNotify?: string[]
): void {
  try {
    const groupName =
      details.groupName ?? new GroupRepository(getDb()).findById(groupId)?.name ?? "a group";
    realtimeBus.publishGroupEvent(
      {
        ...details,
        groupId,
        groupName,
        actor: { id: req.user!.id, name: req.user!.name },
      },
      alsoNotify
    );
  } catch (err) {
    console.error("Failed to publish realtime event", err);
  }
}
