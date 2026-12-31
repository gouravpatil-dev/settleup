import type Database from "better-sqlite3";
import type { GroupActivityEvent } from "../realtime/groupEvents.js";

export class ActivityRepository {
  constructor(private readonly db: Database.Database) {}

  add(event: GroupActivityEvent): void {
    this.db
      .prepare("INSERT INTO group_activity (group_id, event_json) VALUES (?, ?)")
      .run(event.groupId, JSON.stringify(event));
  }

  /** Newest first. */
  listForGroup(groupId: string, limit: number): GroupActivityEvent[] {
    const rows = this.db
      .prepare("SELECT event_json FROM group_activity WHERE group_id = ? ORDER BY seq DESC LIMIT ?")
      .all(groupId, limit) as Array<{ event_json: string }>;
    return rows.map((r) => JSON.parse(r.event_json) as GroupActivityEvent);
  }
}
