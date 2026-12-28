import { createHash } from "node:crypto";
import type Database from "better-sqlite3";
import { randomToken } from "../utils/token.js";

// A plain fast hash is enough here: unlike a password, the token is random.
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export class PasswordResetRepository {
  constructor(private readonly db: Database.Database) {}

  /** Returns the token itself, which exists only in the emailed link. */
  create(userId: string, ttlMs: number): string {
    const now = Date.now();
    this.db
      .prepare("DELETE FROM password_reset_tokens WHERE expires_at <= ?")
      .run(new Date(now).toISOString());
    const token = randomToken();
    this.db
      .prepare("INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
      .run(hash(token), userId, new Date(now + ttlMs).toISOString());
    return token;
  }

  findValidUserId(token: string): string | undefined {
    const row = this.db
      .prepare("SELECT user_id FROM password_reset_tokens WHERE token_hash = ? AND expires_at > ?")
      .get(hash(token), new Date().toISOString()) as { user_id: string } | undefined;
    return row?.user_id;
  }

  countValid(userId: string): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS c FROM password_reset_tokens WHERE user_id = ? AND expires_at > ?")
      .get(userId, new Date().toISOString()) as { c: number };
    return row.c;
  }

  deleteAllForUser(userId: string): void {
    this.db.prepare("DELETE FROM password_reset_tokens WHERE user_id = ?").run(userId);
  }
}
