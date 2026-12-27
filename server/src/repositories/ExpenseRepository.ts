import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type {
  ExpenseParticipantRow,
  ExpenseRow,
  PublicExpense,
  ReceiptMimeType,
  SplitType,
} from "../types/domain.js";
import type { SplitResult } from "../services/splitCalculator.js";

/** An expense row plus its receipt's metadata (never the file bytes). */
type ExpenseRowWithReceipt = ExpenseRow & {
  receipt_mime_type: ReceiptMimeType | null;
  receipt_size_bytes: number | null;
  receipt_uploaded_by: string | null;
  receipt_uploaded_at: string | null;
};

const SELECT_EXPENSE_WITH_RECEIPT = `
  SELECT e.*,
         r.mime_type   AS receipt_mime_type,
         r.size_bytes  AS receipt_size_bytes,
         r.uploaded_by AS receipt_uploaded_by,
         r.uploaded_at AS receipt_uploaded_at
  FROM expenses e
  LEFT JOIN expense_receipts r ON r.expense_id = e.id`;

function toPublicExpense(
  row: ExpenseRowWithReceipt,
  participants: ExpenseParticipantRow[]
): PublicExpense {
  return {
    id: row.id,
    groupId: row.group_id,
    description: row.description,
    amount: row.amount,
    currency: row.currency,
    paidBy: row.paid_by,
    splitType: row.split_type,
    date: row.expense_date,
    category: row.category,
    notes: row.notes,
    recurringId: row.recurring_id,
    receipt: row.receipt_mime_type
      ? {
          mimeType: row.receipt_mime_type,
          size: row.receipt_size_bytes!,
          uploadedBy: row.receipt_uploaded_by!,
          uploadedAt: row.receipt_uploaded_at!,
        }
      : null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    participants: participants.map((p) => ({
      userId: p.user_id,
      amount: p.share_amount,
      percentage: p.percentage,
      shares: p.shares,
    })),
  };
}

export class ExpenseRepository {
  constructor(private readonly db: Database.Database) {}

  createWithParticipants(params: {
    groupId: string;
    description: string;
    amount: number;
    currency: string;
    paidBy: string;
    splitType: SplitType;
    date: string;
    category?: string;
    notes?: string;
    splits: SplitResult[];
    createdBy: string;
    recurringId?: string;
  }): PublicExpense {
    const expenseId = randomUUID();

    const run = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO expenses
             (id, group_id, description, amount, currency, paid_by, split_type, expense_date, category, notes,
              created_by, recurring_id, occurrence_date)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          expenseId,
          params.groupId,
          params.description,
          params.amount,
          params.currency,
          params.paidBy,
          params.splitType,
          params.date,
          params.category ?? null,
          params.notes ?? null,
          params.createdBy,
          params.recurringId ?? null,
          params.recurringId ? params.date : null
        );

      this.insertParticipants(expenseId, params.splits);
    });

    run();
    return this.findById(expenseId)!;
  }

  /** Replaces everything a person can edit. The receipt and schedule link stay. */
  updateWithParticipants(
    id: string,
    params: {
      description: string;
      amount: number;
      currency: string;
      paidBy: string;
      splitType: SplitType;
      date: string;
      category?: string;
      notes?: string;
      splits: SplitResult[];
    }
  ): PublicExpense {
    const run = this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE expenses
           SET description = ?, amount = ?, currency = ?, paid_by = ?, split_type = ?,
               expense_date = ?, category = ?, notes = ?, updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(
          params.description,
          params.amount,
          params.currency,
          params.paidBy,
          params.splitType,
          params.date,
          params.category ?? null,
          params.notes ?? null,
          id
        );
      this.db.prepare("DELETE FROM expense_participants WHERE expense_id = ?").run(id);
      this.insertParticipants(id, params.splits);
    });

    run();
    return this.findById(id)!;
  }

  /** Its shares and receipt go with it (ON DELETE CASCADE). */
  delete(id: string): void {
    this.db.prepare("DELETE FROM expenses WHERE id = ?").run(id);
  }

  private insertParticipants(expenseId: string, splits: SplitResult[]): void {
    const insertParticipant = this.db.prepare(
      `INSERT INTO expense_participants (id, expense_id, user_id, share_amount, percentage, shares)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const split of splits) {
      insertParticipant.run(
        randomUUID(),
        expenseId,
        split.userId,
        split.amount,
        split.percentage,
        split.shares
      );
    }
  }

  findById(id: string): PublicExpense | undefined {
    const row = this.db.prepare(`${SELECT_EXPENSE_WITH_RECEIPT} WHERE e.id = ?`).get(id) as
      | ExpenseRowWithReceipt
      | undefined;
    if (!row) return undefined;

    const participants = this.db
      .prepare("SELECT * FROM expense_participants WHERE expense_id = ? ORDER BY rowid")
      .all(id) as ExpenseParticipantRow[];

    return toPublicExpense(row, participants);
  }

  listForGroup(groupId: string): PublicExpense[] {
    const rows = this.db
      .prepare(
        `${SELECT_EXPENSE_WITH_RECEIPT} WHERE e.group_id = ? ORDER BY e.expense_date DESC, e.created_at DESC`
      )
      .all(groupId) as ExpenseRowWithReceipt[];

    const participantStmt = this.db.prepare(
      "SELECT * FROM expense_participants WHERE expense_id = ? ORDER BY rowid"
    );

    return rows.map((row) =>
      toPublicExpense(row, participantStmt.all(row.id) as ExpenseParticipantRow[])
    );
  }
}

