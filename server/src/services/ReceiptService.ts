import type Database from "better-sqlite3";
import { ExpenseRepository } from "../repositories/ExpenseRepository.js";
import { GroupMemberRepository } from "../repositories/GroupMemberRepository.js";
import { ReceiptRepository, type ReceiptFile } from "../repositories/ReceiptRepository.js";
import { requireGroupMembership } from "../utils/requireMembership.js";
import { AppError, ForbiddenError, NotFoundError, ValidationError } from "../utils/AppError.js";
import { detectReceiptType, MAX_RECEIPT_BYTES } from "../receipts/fileType.js";
import type { PublicExpense, ReceiptMetaRow } from "../types/domain.js";

export class ReceiptService {
  private readonly expenses: ExpenseRepository;
  private readonly members: GroupMemberRepository;
  private readonly receipts: ReceiptRepository;

  constructor(db: Database.Database) {
    this.expenses = new ExpenseRepository(db);
    this.members = new GroupMemberRepository(db);
    this.receipts = new ReceiptRepository(db);
  }

  private requireExpense(groupId: string, expenseId: string, requesterId: string): PublicExpense {
    requireGroupMembership(this.members, groupId, requesterId);
    const expense = this.expenses.findById(expenseId);
    if (!expense || expense.groupId !== groupId) throw new NotFoundError("Expense");
    return expense;
  }

  /**
   * Who may change or remove a receipt once it's there: whoever
   * uploaded it, or the group owner. Same rule as undoing a payment.
   * Anyone in the group can add the first one.
   */
  private assertCanChange(groupId: string, existing: ReceiptMetaRow, requesterId: string): void {
    const membership = this.members.findMembership(groupId, requesterId);
    if (existing.uploaded_by !== requesterId && membership?.role !== "owner") {
      throw new ForbiddenError("Only the person who added this receipt or the group owner can change it");
    }
  }

  upload(groupId: string, expenseId: string, requesterId: string, data: unknown): PublicExpense {
    this.requireExpense(groupId, expenseId, requesterId);

    if (!Buffer.isBuffer(data) || data.length === 0) {
      throw new ValidationError("Choose a JPEG, PNG, WebP or PDF file to upload");
    }
    if (data.length > MAX_RECEIPT_BYTES) {
      throw new AppError("Receipts can be at most 2 MB", 413);
    }
    const mimeType = detectReceiptType(data);
    if (!mimeType) {
      throw new AppError("Receipts must be a JPEG, PNG, WebP or PDF file", 415);
    }

    const existing = this.receipts.findMeta(expenseId);
    if (existing) this.assertCanChange(groupId, existing, requesterId);

    this.receipts.upsert({ expenseId, mimeType, data, uploadedBy: requesterId });
    return this.expenses.findById(expenseId)!;
  }

  getFile(groupId: string, expenseId: string, requesterId: string): ReceiptFile {
    this.requireExpense(groupId, expenseId, requesterId);
    const file = this.receipts.findFile(expenseId);
    if (!file) throw new NotFoundError("Receipt");
    return file;
  }

  remove(groupId: string, expenseId: string, requesterId: string): PublicExpense {
    this.requireExpense(groupId, expenseId, requesterId);
    const existing = this.receipts.findMeta(expenseId);
    if (!existing) throw new NotFoundError("Receipt");
    this.assertCanChange(groupId, existing, requesterId);
    this.receipts.delete(expenseId);
    return this.expenses.findById(expenseId)!;
  }
}
