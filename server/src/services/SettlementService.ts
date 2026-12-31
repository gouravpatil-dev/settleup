import type Database from "better-sqlite3";
import { BalanceService, type GroupMemberBalance } from "./BalanceService.js";
import { ExpenseRepository } from "../repositories/ExpenseRepository.js";
import { PaymentRuleRepository } from "../repositories/PaymentRuleRepository.js";
import { SettlementRepository } from "../repositories/SettlementRepository.js";
import { GroupMemberRepository } from "../repositories/GroupMemberRepository.js";
import { requireGroupMembership } from "../utils/requireMembership.js";
import { UserRepository } from "../repositories/UserRepository.js";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../utils/AppError.js";
import { traceSettlementSteps, type SettlementTransaction } from "../algorithm/settlementOptimizer.js";
import { solveWithRules, type ConstrainedSolution } from "../algorithm/constrainedSettlementSolver.js";
import type { PublicSettlement } from "../types/domain.js";

export interface DisplaySettlementTransaction extends SettlementTransaction {
  fromName: string | null;
  toName: string | null;
  /** True when these two shouldn't pay each other, but there's no other way to settle. */
  breaksRule: boolean;
}

type PlanQuality = Pick<
  ConstrainedSolution,
  "method" | "isMinimal" | "greedyTransactionCount" | "changedByRules" | "unrestrictedTransactionCount"
>;

export interface SettlementPlan extends PlanQuality {
  transactions: DisplaySettlementTransaction[];
}

export interface SettlementExplanationStep extends DisplaySettlementTransaction {
  step: number;
  /** Creditor's remaining amount owed to them, before this step. */
  creditorRemainingBefore: number;
  /** Creditor's remaining amount owed to them, after this step. */
  creditorRemainingAfter: number;
  /** Debtor's remaining amount owed by them, before this step. */
  debtorRemainingBefore: number;
  /** Debtor's remaining amount owed by them, after this step. */
  debtorRemainingAfter: number;
}

export interface SettlementExplanation extends PlanQuality {
  rawObligationCount: number;
  optimizedTransactionCount: number;
  netBalances: GroupMemberBalance[];
  creditors: GroupMemberBalance[];
  debtors: GroupMemberBalance[];
  /** People who settle among themselves, one list per separate cluster of payments. */
  groups: Array<Array<{ userId: string; name: string | null }>>;
  steps: SettlementExplanationStep[];
}

export interface RecordSettlementInput {
  fromUserId: string;
  toUserId: string;
  amount: number;
  date: string;
  note?: string;
}

export class SettlementService {
  private readonly balances: BalanceService;
  private readonly expenses: ExpenseRepository;
  private readonly settlements: SettlementRepository;
  private readonly members: GroupMemberRepository;
  private readonly rules: PaymentRuleRepository;
  private readonly users: UserRepository;

  constructor(db: Database.Database) {
    this.balances = new BalanceService(db);
    this.expenses = new ExpenseRepository(db);
    this.settlements = new SettlementRepository(db);
    this.members = new GroupMemberRepository(db);
    this.rules = new PaymentRuleRepository(db);
    this.users = new UserRepository(db);
  }

  getSettlementPlan(groupId: string, requesterId: string): SettlementPlan {
    // getGroupBalances already enforces membership (404 for non-members).
    const groupBalances = this.balances.getGroupBalances(groupId, requesterId);
    const solution = this.solve(groupId, groupBalances);
    return {
      transactions: this.toDisplay(groupBalances, solution, solution.transactions),
      ...planQuality(solution),
    };
  }

  /**
   * The "Why this settlement?" view: shows the transformation from raw
   * per-expense obligations, through net balances, to the optimized
   * transfer plan, with a step-by-step trace of the payments and who
   * settles with whom, so the algorithm isn't a black box.
   */
  getSettlementExplanation(groupId: string, requesterId: string): SettlementExplanation {
    const groupBalances = this.balances.getGroupBalances(groupId, requesterId);
    const expenseList = this.expenses.listForGroup(groupId);

    // A "raw obligation" is one participant owing the payer their share —
    // the payer's own share of their own expense isn't an obligation to
    // anyone, so it's excluded.
    const rawObligationCount = expenseList.reduce(
      (count, expense) =>
        count + expense.participants.filter((p) => p.userId !== expense.paidBy).length,
      0
    );

    const creditors = groupBalances
      .filter((b) => b.balance > 0)
      .sort((a, b) => b.balance - a.balance);
    const debtors = groupBalances
      .filter((b) => b.balance < 0)
      .sort((a, b) => a.balance - b.balance);

    const solution = this.solve(groupId, groupBalances);
    const rawSteps = traceSettlementSteps(groupBalances, solution.transactions);
    const nameByUserId = new Map(groupBalances.map((b) => [b.userId, b.name]));
    const steps = this.toDisplay(groupBalances, solution, rawSteps);

    return {
      rawObligationCount,
      optimizedTransactionCount: solution.transactions.length,
      ...planQuality(solution),
      netBalances: groupBalances,
      creditors,
      debtors,
      groups: solution.groups.map((ids) =>
        ids.map((userId) => ({ userId, name: nameByUserId.get(userId) ?? null }))
      ),
      steps,
    };
  }

  private solve(groupId: string, groupBalances: GroupMemberBalance[]): ConstrainedSolution {
    const pairs = this.rules.listForGroup(groupId).map((r) => [r.user_a, r.user_b] as const);
    return solveWithRules(groupBalances, pairs);
  }

  private toDisplay<T extends SettlementTransaction>(
    groupBalances: GroupMemberBalance[],
    solution: ConstrainedSolution,
    transactions: T[]
  ): Array<T & DisplaySettlementTransaction> {
    const nameByUserId = new Map(groupBalances.map((b) => [b.userId, b.name]));
    return transactions.map((tx) => ({
      ...tx,
      fromName: nameByUserId.get(tx.from) ?? null,
      toName: nameByUserId.get(tx.to) ?? null,
      breaksRule: solution.ruleBreaking.some((r) => r.from === tx.from && r.to === tx.to),
    }));
  }

  private toPublic(row: {
    id: string;
    group_id: string;
    from_user_id: string;
    to_user_id: string;
    amount: number;
    settled_date: string;
    note: string | null;
    recorded_by: string;
    created_at: string;
  }): PublicSettlement {
    const memberInfo = this.members.listForGroup(row.group_id);
    const nameByUserId = new Map(memberInfo.map((m) => [m.userId, m.name]));
    return {
      id: row.id,
      groupId: row.group_id,
      fromUserId: row.from_user_id,
      toUserId: row.to_user_id,
      amount: row.amount,
      date: row.settled_date,
      note: row.note,
      recordedBy: row.recorded_by,
      createdAt: row.created_at,
      fromName: nameByUserId.get(row.from_user_id) ?? null,
      toName: nameByUserId.get(row.to_user_id) ?? null,
    };
  }

  /** Records an actual payment ("mark as paid"). Does not touch expenses — a
   *  settlement is a separate concept, applied on top when balances are computed. */
  recordSettlement(
    groupId: string,
    requesterId: string,
    input: RecordSettlementInput
  ): PublicSettlement {
    requireGroupMembership(this.members, groupId, requesterId);

    if (!this.members.findMembership(groupId, input.fromUserId)) {
      throw new ValidationError("fromUserId must belong to the group", {
        userId: input.fromUserId,
      });
    }
    if (!this.members.findMembership(groupId, input.toUserId)) {
      throw new ValidationError("toUserId must belong to the group", { userId: input.toUserId });
    }

    const row = this.settlements.create({
      groupId,
      fromUserId: input.fromUserId,
      toUserId: input.toUserId,
      amount: input.amount,
      date: input.date,
      note: input.note,
      recordedBy: requesterId,
    });

    return this.toPublic(row);
  }

  listSettlementHistory(groupId: string, requesterId: string): PublicSettlement[] {
    requireGroupMembership(this.members, groupId, requesterId);
    return this.settlements.listForGroup(groupId).map((row) => this.toPublic(row));
  }

  /** "Mark as unpaid" — undoes a previously recorded settlement. Only the
   *  person who recorded it or the group owner can undo it. */
  deleteSettlement(groupId: string, requesterId: string, settlementId: string): PublicSettlement {
    requireGroupMembership(this.members, groupId, requesterId);

    const settlement = this.settlements.findById(settlementId);
    if (!settlement || settlement.group_id !== groupId) {
      throw new NotFoundError("Settlement");
    }

    const requesterMembership = this.members.findMembership(groupId, requesterId);
    const canDelete =
      settlement.recorded_by === requesterId || requesterMembership?.role === "owner";
    if (!canDelete) {
      throw new ForbiddenError("Only the person who recorded this settlement or the group owner can undo it");
    }

    // People leave only once they're settled up, and nobody can record a
    // payment with them afterwards, so undoing one would leave a debt stuck.
    for (const userId of [settlement.from_user_id, settlement.to_user_id]) {
      if (this.members.findMembership(groupId, userId)) continue;
      const name = this.users.findById(userId)?.name ?? "Someone in this payment";
      throw new ConflictError(
        `${name} has left the group, and this would change their settled balance. Add them back to the group first.`
      );
    }

    // Built before deleting so the caller can say what was undone.
    const removed = this.toPublic(settlement);
    this.settlements.delete(settlementId);
    return removed;
  }
}

function planQuality(solution: ConstrainedSolution): PlanQuality {
  const { method, isMinimal, greedyTransactionCount, changedByRules, unrestrictedTransactionCount } =
    solution;
  return { method, isMinimal, greedyTransactionCount, changedByRules, unrestrictedTransactionCount };
}
