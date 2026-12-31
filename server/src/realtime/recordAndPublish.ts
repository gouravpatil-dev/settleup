import type Database from "better-sqlite3";
import { ActivityRepository } from "../repositories/ActivityRepository.js";
import { realtimeBus, type GroupActivityEvent } from "./groupEvents.js";

/**
 * Notifies the group's open tabs and keeps the event in its history.
 * A deleted group takes its history with it, so that one is only sent.
 * The live notification still goes out if saving fails.
 */
export function recordAndPublish(
  db: Database.Database,
  input: Omit<GroupActivityEvent, "id" | "at">,
  alsoNotify?: string[]
): void {
  const event = realtimeBus.publishGroupEvent(input, alsoNotify);
  if (event.type === "group.deleted") return;
  new ActivityRepository(db).add(event);
}
