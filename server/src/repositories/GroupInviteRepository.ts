import type Database from "better-sqlite3";
import type { GroupInviteRow } from "../types/domain.js";
import { randomToken } from "../utils/token.js";

export class GroupInviteRepository {
  constructor(private readonly db: Database.Database) {}

  /** A group has one link at a time, so this overwrites the previous one. */
  replace(params: { groupId: string; createdBy: string; ttlMs: number }): GroupInviteRow {
    return this.db
      .prepare(
        `INSERT OR REPLACE INTO group_invites (group_id, token, created_by, expires_at)
         VALUES (?, ?, ?, ?) RETURNING *`
      )
      .get(
        params.groupId,
        randomToken(),
        params.createdBy,
        new Date(Date.now() + params.ttlMs).toISOString()
      ) as GroupInviteRow;
  }

  findValidForGroup(groupId: string): GroupInviteRow | undefined {
    return this.db
      .prepare("SELECT * FROM group_invites WHERE group_id = ? AND expires_at > ?")
      .get(groupId, new Date().toISOString()) as GroupInviteRow | undefined;
  }

  findValidByToken(token: string): GroupInviteRow | undefined {
    return this.db
      .prepare("SELECT * FROM group_invites WHERE token = ? AND expires_at > ?")
      .get(token, new Date().toISOString()) as GroupInviteRow | undefined;
  }

  delete(groupId: string): void {
    this.db.prepare("DELETE FROM group_invites WHERE group_id = ?").run(groupId);
  }
}
