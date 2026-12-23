import type Database from "better-sqlite3";
import { GroupMemberRepository } from "../repositories/GroupMemberRepository.js";
import { PaymentRuleRepository } from "../repositories/PaymentRuleRepository.js";
import { requireGroupMembership } from "../utils/requireMembership.js";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../utils/AppError.js";
import type { PaymentRuleRow, PublicPaymentRule } from "../types/domain.js";

/**
 * Phase 14: pairs of members the settlement plan shouldn't ask to pay
 * each other. Rules only shape suggestions; a payment that did happen
 * between the two can still be recorded.
 */
export class PaymentRuleService {
  private readonly members: GroupMemberRepository;
  private readonly rules: PaymentRuleRepository;

  constructor(db: Database.Database) {
    this.members = new GroupMemberRepository(db);
    this.rules = new PaymentRuleRepository(db);
  }

  listRules(groupId: string, requesterId: string): PublicPaymentRule[] {
    requireGroupMembership(this.members, groupId, requesterId);
    return this.toPublic(groupId, this.rules.listForGroup(groupId));
  }

  /** Members can add rules about themselves; the group owner can add any. */
  addRule(groupId: string, requesterId: string, userIds: [string, string]): PublicPaymentRule {
    requireGroupMembership(this.members, groupId, requesterId);
    for (const userId of userIds) {
      if (!this.members.findMembership(groupId, userId)) {
        throw new ValidationError("Both people must belong to the group", { userId });
      }
    }
    if (!userIds.includes(requesterId) && !this.isOwner(groupId, requesterId)) {
      throw new ForbiddenError("Only the group owner can add a rule about other people");
    }

    const row = this.rules.create({ groupId, userIds, createdBy: requesterId });
    if (!row) throw new ConflictError("There's already a rule for these two people");
    return this.toPublic(groupId, [row])[0];
  }

  /** Same rule as undoing a payment: whoever added it, or the group owner. */
  removeRule(groupId: string, requesterId: string, ruleId: string): PublicPaymentRule {
    requireGroupMembership(this.members, groupId, requesterId);
    const row = this.rules.findById(ruleId);
    if (!row || row.group_id !== groupId) throw new NotFoundError("Payment rule");
    if (row.created_by !== requesterId && !this.isOwner(groupId, requesterId)) {
      throw new ForbiddenError("Only the person who added this rule or the group owner can remove it");
    }
    this.rules.delete(ruleId);
    return this.toPublic(groupId, [row])[0];
  }

  private isOwner(groupId: string, userId: string): boolean {
    return this.members.findMembership(groupId, userId)?.role === "owner";
  }

  private toPublic(groupId: string, rows: PaymentRuleRow[]): PublicPaymentRule[] {
    const nameByUserId = new Map(this.members.listForGroup(groupId).map((m) => [m.userId, m.name]));
    // Rules are deleted with the membership, so both people are always members.
    const person = (userId: string) => ({ userId, name: nameByUserId.get(userId)! });
    return rows.map((row) => ({
      id: row.id,
      groupId: row.group_id,
      people: [person(row.user_a), person(row.user_b)],
      createdBy: row.created_by,
      createdAt: row.created_at,
    }));
  }
}
