import type Database from "better-sqlite3";
import { env } from "../config/env.js";
import { ExpenseRepository } from "../repositories/ExpenseRepository.js";
import { GroupMemberRepository } from "../repositories/GroupMemberRepository.js";
import { RecurringExpenseRepository } from "../repositories/RecurringExpenseRepository.js";
import { requireGroupMembership } from "../utils/requireMembership.js";
import { ForbiddenError, NotFoundError, ValidationError } from "../utils/AppError.js";
import { calculateSplit, type SplitParticipantsInput } from "./splitCalculator.js";
import { nextOccurrence, shiftDays, todayInTimeZone } from "../recurring/schedule.js";
import type {
  PublicExpense,
  PublicRecurringExpense,
  RecurringExpenseRow,
  RecurringFrequency,
} from "../types/domain.js";

/** How far back a schedule may start. Keeps a typo like 2016 from creating hundreds of expenses. */
export const MAX_BACKDATE_DAYS = 366;
/** Upper bound on occurrences created for one schedule in one pass. The next pass carries on. */
export const MAX_OCCURRENCES_PER_RUN = 60;

export const MEMBER_LEFT_REASON =
  "Paused automatically: someone in this split is no longer in the group.";

export interface CreateRecurringInput {
  description: string;
  amount: number;
  currency: string;
  paidBy: string;
  category?: string;
  notes?: string;
  frequency: RecurringFrequency;
  interval: number;
  startDate: string;
  endDate?: string;
  split: SplitParticipantsInput;
}

export interface GenerationResult {
  recurring: RecurringExpenseRow;
  created: PublicExpense[];
  /** True if this pass paused the schedule (someone in the split left). */
  paused: boolean;
}

function toPublic(row: RecurringExpenseRow): PublicRecurringExpense {
  return {
    id: row.id,
    groupId: row.group_id,
    description: row.description,
    amount: row.amount,
    currency: row.currency,
    paidBy: row.paid_by,
    splitType: row.split_type,
    participants: JSON.parse(row.participants_json),
    category: row.category,
    notes: row.notes,
    frequency: row.frequency,
    interval: row.interval_count,
    startDate: row.start_date,
    endDate: row.end_date,
    occurrencesGenerated: row.occurrences_generated,
    nextDate: row.next_date,
    active: row.active === 1,
    pausedReason: row.paused_reason,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function scheduleOf(row: RecurringExpenseRow) {
  return {
    startDate: row.start_date,
    frequency: row.frequency,
    interval: row.interval_count,
    endDate: row.end_date,
  };
}

/**
 * Phase 12: recurring expenses (rent, subscriptions, a weekly maid).
 *
 * A schedule is a saved expense plus a rule. Real expenses are created
 * from it when an occurrence falls due ("materialised"), so balances,
 * settlements, analytics and CSV export need no special cases: they
 * just see ordinary expenses with a recurringId.
 *
 * Due occurrences are created lazily, whenever someone opens the group,
 * plus on server start and once an hour. That matters on a free host
 * that sleeps when idle: nothing is missed, it's caught up on wake.
 */
export class RecurringExpenseService {
  private readonly db: Database.Database;
  private readonly expenses: ExpenseRepository;
  private readonly members: GroupMemberRepository;
  private readonly recurring: RecurringExpenseRepository;
  private readonly today: () => string;

  constructor(db: Database.Database, today: () => string = () => todayInTimeZone(env.APP_TIMEZONE)) {
    this.db = db;
    this.expenses = new ExpenseRepository(db);
    this.members = new GroupMemberRepository(db);
    this.recurring = new RecurringExpenseRepository(db);
    this.today = today;
  }

  private splitMembers(row: { paid_by: string; participants_json: string }): string[] {
    const participants = JSON.parse(row.participants_json) as Array<{ userId: string }>;
    return [row.paid_by, ...participants.map((p) => p.userId)];
  }

  private everyoneStillMember(groupId: string, userIds: string[]): boolean {
    return userIds.every((id) => this.members.findMembership(groupId, id) !== undefined);
  }

  private requireSchedule(groupId: string, recurringId: string, requesterId: string) {
    requireGroupMembership(this.members, groupId, requesterId);
    const row = this.recurring.findById(recurringId);
    if (!row || row.group_id !== groupId) throw new NotFoundError("Recurring expense");
    return row;
  }

  /** Same rule as undoing a payment: whoever set it up, or the group owner. */
  private assertCanManage(row: RecurringExpenseRow, requesterId: string): void {
    const membership = this.members.findMembership(row.group_id, requesterId);
    if (row.created_by !== requesterId && membership?.role !== "owner") {
      throw new ForbiddenError("Only the person who set up this recurring expense or the group owner can change it");
    }
  }

  create(
    groupId: string,
    requesterId: string,
    input: CreateRecurringInput
  ): { recurring: PublicRecurringExpense; generated: PublicExpense[] } {
    requireGroupMembership(this.members, groupId, requesterId);

    const participantIds = input.split.participants.map((p) => p.userId);
    for (const userId of [input.paidBy, ...participantIds]) {
      if (!this.members.findMembership(groupId, userId)) {
        throw new ValidationError("All participants must belong to the group", { userId });
      }
    }
    // Validates the split now, so a bad split fails here rather than on every occurrence.
    calculateSplit(input.amount, input.split);

    const earliest = shiftDays(this.today(), -MAX_BACKDATE_DAYS);
    if (input.startDate < earliest) {
      throw new ValidationError("A recurring expense can start at most a year ago", {
        startDate: [`Pick ${earliest} or later`],
      });
    }

    const nextDate = nextOccurrence(
      {
        startDate: input.startDate,
        frequency: input.frequency,
        interval: input.interval,
        endDate: input.endDate ?? null,
      },
      0
    );

    const row = this.recurring.create({
      groupId,
      description: input.description,
      amount: input.amount,
      currency: input.currency,
      paidBy: input.paidBy,
      splitType: input.split.splitType,
      participants: input.split.participants,
      category: input.category,
      notes: input.notes,
      frequency: input.frequency,
      interval: input.interval,
      startDate: input.startDate,
      endDate: input.endDate,
      nextDate,
      createdBy: requesterId,
    });

    // A schedule starting today (or in the past) adds those expenses now.
    const result = this.generateFor(row);
    return { recurring: toPublic(result.recurring), generated: result.created };
  }

  list(groupId: string, requesterId: string): PublicRecurringExpense[] {
    requireGroupMembership(this.members, groupId, requesterId);
    return this.recurring.listForGroup(groupId).map(toPublic);
  }

  get(groupId: string, recurringId: string, requesterId: string): PublicRecurringExpense {
    return toPublic(this.requireSchedule(groupId, recurringId, requesterId));
  }

  /**
   * Pause or resume. Resuming does not back-fill what was missed while
   * paused (that's what pausing means); it carries on from today.
   */
  setActive(
    groupId: string,
    recurringId: string,
    requesterId: string,
    active: boolean
  ): { recurring: PublicRecurringExpense; generated: PublicExpense[] } {
    const row = this.requireSchedule(groupId, recurringId, requesterId);
    this.assertCanManage(row, requesterId);

    if (!active) {
      this.recurring.setActive(row.id, false, null);
      return { recurring: toPublic(this.recurring.findById(row.id)!), generated: [] };
    }

    if (!this.everyoneStillMember(groupId, this.splitMembers(row))) {
      throw new ValidationError(
        "Someone in this split has left the group. Delete this schedule and set up a new one."
      );
    }

    const today = this.today();
    let generated = row.occurrences_generated;
    let next = nextOccurrence(scheduleOf(row), generated);
    while (next !== null && next < today) {
      generated += 1;
      next = nextOccurrence(scheduleOf(row), generated);
    }

    const resume = this.db.transaction(() => {
      this.recurring.setProgress(row.id, generated, next);
      this.recurring.setActive(row.id, true, null);
    });
    resume();

    const result = this.generateFor(this.recurring.findById(row.id)!);
    return { recurring: toPublic(result.recurring), generated: result.created };
  }

  /** Stops the schedule. Expenses it already created stay, as ordinary expenses. */
  delete(groupId: string, recurringId: string, requesterId: string): PublicRecurringExpense {
    const row = this.requireSchedule(groupId, recurringId, requesterId);
    this.assertCanManage(row, requesterId);
    this.recurring.delete(row.id);
    return toPublic(row);
  }

  /** Creates every due occurrence, for one group or for all of them. */
  processDue(groupId?: string): GenerationResult[] {
    return this.recurring
      .listDue(this.today(), groupId)
      .map((row) => this.generateFor(row))
      .filter((r) => r.created.length > 0 || r.paused);
  }

  private generateFor(initial: RecurringExpenseRow): GenerationResult {
    const today = this.today();
    const created: PublicExpense[] = [];
    let row = initial;
    let paused = false;

    for (let i = 0; i < MAX_OCCURRENCES_PER_RUN; i++) {
      if (row.active !== 1 || row.next_date === null || row.next_date > today) break;

      if (!this.everyoneStillMember(row.group_id, this.splitMembers(row))) {
        this.recurring.setActive(row.id, false, MEMBER_LEFT_REASON);
        paused = true;
        row = this.recurring.findById(row.id)!;
        break;
      }

      const date = row.next_date;
      const current = row;
      const step = this.db.transaction(() => {
        let expense: PublicExpense | undefined;
        // The unique index makes a duplicate impossible; this check just
        // keeps a re-run from tripping over it.
        if (!this.recurring.occurrenceExists(current.id, date)) {
          const split = {
            splitType: current.split_type,
            participants: JSON.parse(current.participants_json),
          } as SplitParticipantsInput;
          expense = this.expenses.createWithParticipants({
            groupId: current.group_id,
            description: current.description,
            amount: current.amount,
            currency: current.currency,
            paidBy: current.paid_by,
            splitType: current.split_type,
            date,
            category: current.category ?? undefined,
            notes: current.notes ?? undefined,
            splits: calculateSplit(current.amount, split),
            createdBy: current.created_by,
            recurringId: current.id,
          });
        }
        const generated = current.occurrences_generated + 1;
        this.recurring.setProgress(current.id, generated, nextOccurrence(scheduleOf(current), generated));
        return expense;
      });

      const expense = step();
      if (expense) created.push(expense);
      row = this.recurring.findById(row.id)!;
    }

    return { recurring: row, created, paused };
  }
}
