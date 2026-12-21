import type Database from "better-sqlite3";
import type { ReceiptMetaRow, ReceiptMimeType } from "../types/domain.js";

export interface ReceiptFile extends ReceiptMetaRow {
  data: Buffer;
}

export class ReceiptRepository {
  constructor(private readonly db: Database.Database) {}

  /** Inserts or replaces the single receipt attached to an expense. */
  upsert(params: {
    expenseId: string;
    mimeType: ReceiptMimeType;
    data: Buffer;
    uploadedBy: string;
  }): ReceiptMetaRow {
    this.db
      .prepare(
        `INSERT INTO expense_receipts (expense_id, mime_type, size_bytes, data, uploaded_by)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(expense_id) DO UPDATE SET
           mime_type = excluded.mime_type,
           size_bytes = excluded.size_bytes,
           data = excluded.data,
           uploaded_by = excluded.uploaded_by,
           uploaded_at = datetime('now')`
      )
      .run(params.expenseId, params.mimeType, params.data.length, params.data, params.uploadedBy);
    return this.findMeta(params.expenseId)!;
  }

  findMeta(expenseId: string): ReceiptMetaRow | undefined {
    return this.db
      .prepare(
        `SELECT expense_id, mime_type, size_bytes, uploaded_by, uploaded_at
         FROM expense_receipts WHERE expense_id = ?`
      )
      .get(expenseId) as ReceiptMetaRow | undefined;
  }

  findFile(expenseId: string): ReceiptFile | undefined {
    return this.db
      .prepare("SELECT * FROM expense_receipts WHERE expense_id = ?")
      .get(expenseId) as ReceiptFile | undefined;
  }

  delete(expenseId: string): void {
    this.db.prepare("DELETE FROM expense_receipts WHERE expense_id = ?").run(expenseId);
  }
}
