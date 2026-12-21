import type Database from "better-sqlite3";
import { ExpenseRepository } from "../repositories/ExpenseRepository.js";
import { GroupMemberRepository } from "../repositories/GroupMemberRepository.js";
import { GroupRepository } from "../repositories/GroupRepository.js";
import { SettlementRepository } from "../repositories/SettlementRepository.js";
import { requireGroupMembership } from "../utils/requireMembership.js";
import { NotFoundError } from "../utils/AppError.js";
import { formatAmount, slugify, toCsv, type CsvCell } from "../export/csv.js";

export interface CsvFile {
  filename: string;
  content: string;
}

const SPLIT_LABEL = {
  equal: "Equal",
  exact: "Exact amounts",
  percentage: "Percentage",
  shares: "Shares",
} as const;

/**
 * Phase 12: CSV export of a group's expenses and payments, for
 * spreadsheets and record-keeping. Includes everything ever recorded,
 * people who have since left the group too, so the totals in the file
 * always match the app.
 */
export class ExportService {
  constructor(private readonly db: Database.Database) {}

  private context(groupId: string, requesterId: string) {
    const members = new GroupMemberRepository(this.db);
    requireGroupMembership(members, groupId, requesterId);
    const group = new GroupRepository(this.db).findById(groupId);
    if (!group) throw new NotFoundError("Group");
    return { group, currentMembers: members.listForGroup(groupId) };
  }

  /**
   * Display name for every user id, including former members (their
   * user row outlives the membership). Two people with the same name
   * get their email added so spreadsheet columns stay unambiguous.
   */
  private namesFor(userIds: string[]): Map<string, string> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return new Map();
    const rows = this.db
      .prepare(`SELECT id, name, email FROM users WHERE id IN (${unique.map(() => "?").join(",")})`)
      .all(...unique) as Array<{ id: string; name: string; email: string }>;
    const nameCount = new Map<string, number>();
    for (const r of rows) nameCount.set(r.name, (nameCount.get(r.name) ?? 0) + 1);
    return new Map(
      rows.map((r) => [r.id, (nameCount.get(r.name) ?? 0) > 1 ? `${r.name} (${r.email})` : r.name])
    );
  }

  private filename(groupName: string, kind: string, today: string): string {
    return `${slugify(groupName)}-${kind}-${today}.csv`;
  }

  expensesCsv(groupId: string, requesterId: string, today: string): CsvFile {
    const { group, currentMembers } = this.context(groupId, requesterId);
    // Oldest first: the natural order for a ledger.
    const expenses = new ExpenseRepository(this.db).listForGroup(groupId).reverse();

    const involved = new Set<string>();
    for (const e of expenses) {
      involved.add(e.paidBy);
      for (const p of e.participants) involved.add(p.userId);
    }
    // One share column per person: current members in join order, then
    // anyone who has since left.
    const people = [
      ...currentMembers.map((m) => m.userId),
      ...[...involved].filter((id) => !currentMembers.some((m) => m.userId === id)),
    ];
    const names = this.namesFor(people);
    const label = (id: string) => names.get(id) ?? "Unknown user";

    const header: CsvCell[] = [
      "Date",
      "Description",
      "Category",
      "Paid by",
      "Amount",
      "Currency",
      "Split",
      "Recurring",
      "Receipt",
      "Notes",
      ...people.map((id) => `${label(id)} share`),
    ];

    const rows: CsvCell[][] = expenses.map((e) => {
      const shareBy = new Map(e.participants.map((p) => [p.userId, p.amount]));
      return [
        e.date,
        e.description,
        e.category,
        label(e.paidBy),
        formatAmount(e.amount),
        e.currency,
        SPLIT_LABEL[e.splitType],
        e.recurringId ? "Yes" : "No",
        e.receipt ? "Yes" : "No",
        e.notes,
        ...people.map((id) => (shareBy.has(id) ? formatAmount(shareBy.get(id)!) : "")),
      ];
    });

    return { filename: this.filename(group.name, "expenses", today), content: toCsv([header, ...rows]) };
  }

  settlementsCsv(groupId: string, requesterId: string, today: string): CsvFile {
    const { group } = this.context(groupId, requesterId);
    const settlements = new SettlementRepository(this.db).listForGroup(groupId).reverse();
    const names = this.namesFor(
      settlements.flatMap((s) => [s.from_user_id, s.to_user_id, s.recorded_by])
    );
    const label = (id: string) => names.get(id) ?? "Unknown user";

    const header: CsvCell[] = ["Date", "From", "To", "Amount", "Currency", "Note", "Recorded by"];
    const rows: CsvCell[][] = settlements.map((s) => [
      s.settled_date,
      label(s.from_user_id),
      label(s.to_user_id),
      formatAmount(s.amount),
      "INR",
      s.note,
      label(s.recorded_by),
    ]);

    return { filename: this.filename(group.name, "payments", today), content: toCsv([header, ...rows]) };
  }
}
