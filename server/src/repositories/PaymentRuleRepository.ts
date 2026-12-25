import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { PaymentRuleRow } from "../types/domain.js";

export class PaymentRuleRepository {
  constructor(private readonly db: Database.Database) {}

  /** Returns undefined if the pair already has a rule, whichever way round it was added. */
  create(params: {
    groupId: string;
    userIds: [string, string];
    createdBy: string;
  }): PaymentRuleRow | undefined {
    const id = randomUUID();
    const [userA, userB] = [...params.userIds].sort();
    this.db
      .prepare(
        `INSERT INTO payment_rules (id, group_id, user_a, user_b, created_by)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (group_id, user_a, user_b) DO NOTHING`
      )
      .run(id, params.groupId, userA, userB, params.createdBy);
    return this.findById(id);
  }

  findById(id: string): PaymentRuleRow | undefined {
    return this.db.prepare("SELECT * FROM payment_rules WHERE id = ?").get(id) as
      | PaymentRuleRow
      | undefined;
  }

  listForGroup(groupId: string): PaymentRuleRow[] {
    return this.db
      .prepare("SELECT * FROM payment_rules WHERE group_id = ? ORDER BY created_at, id")
      .all(groupId) as PaymentRuleRow[];
  }

  delete(id: string): void {
    this.db.prepare("DELETE FROM payment_rules WHERE id = ?").run(id);
  }
}
