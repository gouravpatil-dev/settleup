import { apiFetch, apiFetchBlob } from "./api";
import type { Expense, SplitType } from "../types";

export type CreateExpenseParticipant =
  | { userId: string }
  | { userId: string; amount: number }
  | { userId: string; percentage: number }
  | { userId: string; shares: number };

export interface CreateExpenseInput {
  description: string;
  amount: number;
  currency?: string;
  paidBy: string;
  date: string;
  category?: string;
  notes?: string;
  splitType: SplitType;
  participants: CreateExpenseParticipant[];
}

export function listExpenses(groupId: string): Promise<{ expenses: Expense[] }> {
  return apiFetch(`/groups/${groupId}/expenses`);
}

export function getExpense(groupId: string, expenseId: string): Promise<{ expense: Expense }> {
  return apiFetch(`/groups/${groupId}/expenses/${expenseId}`);
}

export function createExpense(
  groupId: string,
  input: CreateExpenseInput
): Promise<{ expense: Expense }> {
  return apiFetch(`/groups/${groupId}/expenses`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** Replaces the whole expense, so send every field, not just the changed ones. */
export function updateExpense(
  groupId: string,
  expenseId: string,
  input: CreateExpenseInput
): Promise<{ expense: Expense }> {
  return apiFetch(`/groups/${groupId}/expenses/${expenseId}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function deleteExpense(groupId: string, expenseId: string): Promise<void> {
  return apiFetch(`/groups/${groupId}/expenses/${expenseId}`, { method: "DELETE" });
}

// ---------- Phase 12: receipts ----------

/** Receipts are capped at 2 MB on the server; checked here too so the user hears it before uploading. */
export const MAX_RECEIPT_BYTES = 2 * 1024 * 1024;
export const RECEIPT_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

function receiptPath(groupId: string, expenseId: string) {
  return `/groups/${groupId}/expenses/${expenseId}/receipt`;
}

/** Sends the file as the raw request body; the server works out its type from the bytes. */
export function uploadReceipt(
  groupId: string,
  expenseId: string,
  file: Blob
): Promise<{ expense: Expense }> {
  return apiFetch(receiptPath(groupId, expenseId), {
    method: "PUT",
    body: file,
    headers: { "Content-Type": file.type || "application/octet-stream" },
  });
}

export function fetchReceipt(groupId: string, expenseId: string) {
  return apiFetchBlob(receiptPath(groupId, expenseId));
}

export function deleteReceipt(groupId: string, expenseId: string): Promise<void> {
  return apiFetch(receiptPath(groupId, expenseId), { method: "DELETE" });
}

/** A problem with a chosen file, or null if it's fine to upload. */
export function receiptFileProblem(file: File): string | null {
  if (file.size > MAX_RECEIPT_BYTES) return "Receipts can be at most 2 MB";
  if (file.type && !RECEIPT_ACCEPT.split(",").includes(file.type)) {
    return "Receipts must be a JPEG, PNG, WebP or PDF file";
  }
  return null;
}
