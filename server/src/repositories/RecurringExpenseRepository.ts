import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { RecurringExpenseRow, RecurringFrequency, SplitType } from "../types/domain.js";

export interface CreateRecurringParams {
  groupId: string;
  description: string;
  amount: number;
  currency: string;
  paidBy: string;
  splitType: SplitType;
  participants: unknown[];
  category?: string;
  notes?: string;
  frequency: RecurringFrequency;
  interval: number;
  startDate: string;
  endDate?: string;
  nextDate: string | null;
  createdBy: string;
}

export class RecurringExpenseRepository {
  constructor(private readonly db: Database.Database) {}

  create(params: CreateRecurringParams): RecurringExpenseRow {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO recurring_expenses
           (id, group_id, description, amount, currency, paid_by, split_type, participants_json,
            category, notes, frequency, interval_count, start_date, end_date, next_date, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        params.groupId,
        params.description,
        params.amount,
        params.currency,
        params.paidBy,
        params.splitType,
        JSON.stringify(params.participants),
        params.category ?? null,
        params.notes ?? null,
        params.frequency,
        params.interval,
        params.startDate,
        params.endDate ?? null,
        params.nextDate,
        params.createdBy
      );
    return this.findById(id)!;
  }

  findById(id: string): RecurringExpenseRow | undefined {
    return this.db.prepare("SELECT * FROM recurring_expenses WHERE id = ?").get(id) as
      | RecurringExpenseRow
      | undefined;
  }

  listForGroup(groupId: string): RecurringExpenseRow[] {
    return this.db
      .prepare(
        `SELECT * FROM recurring_expenses WHERE group_id = ?
         ORDER BY active DESC, next_date IS NULL, next_date ASC, created_at ASC`
      )
      .all(groupId) as RecurringExpenseRow[];
  }

  /** Active schedules with an occurrence on or before `today`. */
  listDue(today: string, groupId?: string): RecurringExpenseRow[] {
    if (groupId) {
      return this.db
        .prepare(
          `SELECT * FROM recurring_expenses
           WHERE active = 1 AND next_date IS NOT NULL AND next_date <= ? AND group_id = ?`
        )
        .all(today, groupId) as RecurringExpenseRow[];
    }
    return this.db
      .prepare(
        `SELECT * FROM recurring_expenses
         WHERE active = 1 AND next_date IS NOT NULL AND next_date <= ?`
      )
      .all(today) as RecurringExpenseRow[];
  }

  setProgress(id: string, occurrencesGenerated: number, nextDate: string | null): void {
    this.db
      .prepare(
        `UPDATE recurring_expenses
         SET occurrences_generated = ?, next_date = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(occurrencesGenerated, nextDate, id);
  }

  setActive(id: string, active: boolean, pausedReason: string | null): void {
    this.db
      .prepare(
        `UPDATE recurring_expenses
         SET active = ?, paused_reason = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(active ? 1 : 0, pausedReason, id);
  }

  occurrenceExists(id: string, date: string): boolean {
    return (
      this.db
        .prepare("SELECT 1 FROM expenses WHERE recurring_id = ? AND occurrence_date = ?")
        .get(id, date) !== undefined
    );
  }

  delete(id: string): void {
    this.db.prepare("DELETE FROM recurring_expenses WHERE id = ?").run(id);
  }
}
