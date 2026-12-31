import type Database from "better-sqlite3";
import { ExpenseRepository } from "../repositories/ExpenseRepository.js";
import { GroupMemberRepository } from "../repositories/GroupMemberRepository.js";
import { UserRepository } from "../repositories/UserRepository.js";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../utils/AppError.js";
import { requireGroupMembership } from "../utils/requireMembership.js";
import { calculateSplit, type SplitParticipantsInput } from "./splitCalculator.js";
import { CURRENCY } from "../schemas/expenseSchemas.js";
import type { PublicExpense } from "../types/domain.js";

export interface CreateExpenseInput {
  description: string;
  amount: number;
  currency: string;
  paidBy: string;
  date: string;
  category?: string;
  notes?: string;
  split: SplitParticipantsInput;
}

/** Leaving the currency out keeps the expense's current one. */
export type UpdateExpenseInput = Omit<CreateExpenseInput, "currency"> & { currency?: string };

type Effect = Pick<PublicExpense, "paidBy" | "amount" | "participants">;

/** How much an expense moves one person's balance: what they paid minus their share. */
function balanceEffect(expense: Effect | null, userId: string): number {
  if (!expense) return 0;
  const paid = expense.paidBy === userId ? expense.amount : 0;
  return paid - (expense.participants.find((p) => p.userId === userId)?.amount ?? 0);
}

export class ExpenseService {
  private readonly expenses: ExpenseRepository;
  private readonly members: GroupMemberRepository;
  private readonly users: UserRepository;

  constructor(db: Database.Database) {
    this.expenses = new ExpenseRepository(db);
    this.members = new GroupMemberRepository(db);
    this.users = new UserRepository(db);
  }

  private assertAllMembersOfGroup(groupId: string, userIds: string[]): void {
    for (const userId of userIds) {
      if (!this.members.findMembership(groupId, userId)) {
        throw new ValidationError("All participants must belong to the group", { userId });
      }
    }
  }

  createExpense(groupId: string, requesterId: string, input: CreateExpenseInput): PublicExpense {
    requireGroupMembership(this.members, groupId, requesterId);

    const participantIds = input.split.participants.map((p) => p.userId);
    this.assertAllMembersOfGroup(groupId, [input.paidBy, ...participantIds]);

    const splits = calculateSplit(input.amount, input.split);

    return this.expenses.createWithParticipants({
      groupId,
      description: input.description,
      amount: input.amount,
      currency: input.currency,
      paidBy: input.paidBy,
      splitType: input.split.splitType,
      date: input.date,
      category: input.category,
      notes: input.notes,
      splits,
      createdBy: requesterId,
    });
  }

  /** Whoever added the expense, whoever paid for it, or the group owner. */
  private assertCanChange(expense: PublicExpense, requesterId: string): void {
    if (expense.createdBy === requesterId || expense.paidBy === requesterId) return;
    if (this.members.findMembership(expense.groupId, requesterId)?.role === "owner") return;
    throw new ForbiddenError(
      "Only the person who added this expense, the person who paid, or the group owner can change it"
    );
  }

  /**
   * People can only be removed from a group once they're settled up, and
   * nobody can record a payment with them afterwards. So a change may not
   * move a former member's balance, or it would be stuck.
   */
  private assertFormerMembersUnaffected(before: PublicExpense, after: Effect | null): void {
    const involved = new Set(
      [before, after].flatMap((e) => (e ? [e.paidBy, ...e.participants.map((p) => p.userId)] : []))
    );
    for (const userId of involved) {
      if (this.members.findMembership(before.groupId, userId)) continue;
      if (balanceEffect(before, userId) === balanceEffect(after, userId)) continue;
      const name = this.users.findById(userId)?.name ?? "Someone on this expense";
      throw new ConflictError(
        `${name} has left the group, and this would change their settled balance. Add them back to the group first.`
      );
    }
  }

  /** Replaces the expense's details and split. Its receipt and schedule link stay. */
  updateExpense(
    groupId: string,
    expenseId: string,
    requesterId: string,
    input: UpdateExpenseInput
  ): PublicExpense {
    const expense = this.getExpense(groupId, expenseId, requesterId);
    this.assertCanChange(expense, requesterId);

    const currency = input.currency ?? expense.currency;
    if (currency !== CURRENCY && currency !== expense.currency) {
      throw new ValidationError("Only rupees (INR) are supported");
    }

    // Former members may stay on an expense they're already part of, but not join one.
    const position = new Map(expense.participants.map((p, i) => [p.userId, i]));
    const newcomers = [input.paidBy, ...input.split.participants.map((p) => p.userId)].filter(
      (id) => !position.has(id) && id !== expense.paidBy
    );
    this.assertAllMembersOfGroup(groupId, newcomers);

    // The odd paise of an uneven split go to whoever is listed first. Keep the
    // saved order, so fixing a typo never shifts a paisa between people.
    const rank = (p: { userId: string }) => position.get(p.userId) ?? position.size;
    const split = {
      ...input.split,
      participants: [...input.split.participants].sort((a, b) => rank(a) - rank(b)),
    } as SplitParticipantsInput;
    const splits = calculateSplit(input.amount, split);

    this.assertFormerMembersUnaffected(expense, {
      paidBy: input.paidBy,
      amount: input.amount,
      participants: splits,
    });

    return this.expenses.updateWithParticipants(expenseId, {
      description: input.description,
      amount: input.amount,
      currency,
      paidBy: input.paidBy,
      splitType: split.splitType,
      date: input.date,
      category: input.category,
      notes: input.notes,
      splits,
    });
  }

  /** Returns the removed expense, so the caller can say what was deleted. */
  deleteExpense(groupId: string, expenseId: string, requesterId: string): PublicExpense {
    const expense = this.getExpense(groupId, expenseId, requesterId);
    this.assertCanChange(expense, requesterId);
    this.assertFormerMembersUnaffected(expense, null);
    this.expenses.delete(expenseId);
    return expense;
  }

  listExpensesForGroup(groupId: string, requesterId: string): PublicExpense[] {
    requireGroupMembership(this.members, groupId, requesterId);
    return this.expenses.listForGroup(groupId);
  }

  getExpense(groupId: string, expenseId: string, requesterId: string): PublicExpense {
    requireGroupMembership(this.members, groupId, requesterId);
    const expense = this.expenses.findById(expenseId);
    if (!expense || expense.groupId !== groupId) {
      throw new NotFoundError("Expense");
    }
    return expense;
  }
}
