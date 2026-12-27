import type { Expense, GroupMember } from "../types";

/**
 * Whoever added the expense, whoever paid for it, or the group owner can
 * edit or delete it. Only decides which buttons to show; the server
 * enforces the same rule.
 */
export function canChangeExpense(
  expense: Pick<Expense, "createdBy" | "paidBy">,
  members: GroupMember[],
  userId: string | undefined
): boolean {
  if (!userId) return false;
  if (expense.createdBy === userId || expense.paidBy === userId) return true;
  return members.some((m) => m.userId === userId && m.role === "owner");
}
