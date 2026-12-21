import type Database from "better-sqlite3";
import { ExpenseRepository } from "../repositories/ExpenseRepository.js";
import { GroupMemberRepository } from "../repositories/GroupMemberRepository.js";
import { SettlementRepository } from "../repositories/SettlementRepository.js";
import { UserRepository } from "../repositories/UserRepository.js";
import { requireGroupMembership } from "../utils/requireMembership.js";
import {
  computeGroupAnalytics,
  type GroupAnalytics,
  type MemberSpend,
} from "../analytics/groupAnalytics.js";

export interface NamedMemberSpend extends MemberSpend {
  name: string | null;
  /** false for someone who appears in the history but has left the group. */
  isMember: boolean;
}

export interface GroupAnalyticsResponse extends Omit<GroupAnalytics, "byMember"> {
  currency: string;
  byMember: NamedMemberSpend[];
}

export class AnalyticsService {
  private readonly members: GroupMemberRepository;
  private readonly expenses: ExpenseRepository;
  private readonly settlements: SettlementRepository;
  private readonly users: UserRepository;

  constructor(db: Database.Database) {
    this.members = new GroupMemberRepository(db);
    this.expenses = new ExpenseRepository(db);
    this.settlements = new SettlementRepository(db);
    this.users = new UserRepository(db);
  }

  getGroupAnalytics(groupId: string, requesterId: string): GroupAnalyticsResponse {
    requireGroupMembership(this.members, groupId, requesterId);

    const memberRows = this.members.listForGroup(groupId);
    const expenseRows = this.expenses.listForGroup(groupId);
    const settlementRows = this.settlements.listForGroup(groupId);

    const analytics = computeGroupAnalytics({
      memberIds: memberRows.map((m) => m.userId),
      expenses: expenseRows.map((e) => ({
        id: e.id,
        description: e.description,
        amount: e.amount,
        paidBy: e.paidBy,
        date: e.date,
        category: e.category,
        participants: e.participants.map((p) => ({ userId: p.userId, amount: p.amount })),
      })),
      settlements: settlementRows.map((s) => ({
        fromUserId: s.from_user_id,
        toUserId: s.to_user_id,
        amount: s.amount,
      })),
    });

    const memberInfo = new Map(memberRows.map((m) => [m.userId, m]));

    return {
      // Like balances, analytics sums amounts without converting
      // currencies; the UI only ever creates INR expenses (see README
      // known limitations). The field is here so the client never has
      // to assume it.
      currency: "INR",
      totals: analytics.totals,
      byMonth: analytics.byMonth,
      byCategory: analytics.byCategory,
      byMember: analytics.byMember.map((m) => {
        const info = memberInfo.get(m.userId);
        return {
          ...m,
          // Former members are looked up directly so their row still
          // has a name instead of a bare id.
          name: info?.name ?? this.users.findById(m.userId)?.name ?? null,
          isMember: info !== undefined,
        };
      }),
    };
  }
}
