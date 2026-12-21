import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3";
import { runMigrations } from "../db/migrate.js";
import {
  MAX_OCCURRENCES_PER_RUN,
  MEMBER_LEFT_REASON,
  RecurringExpenseService,
  type CreateRecurringInput,
} from "./RecurringExpenseService.js";

/**
 * Service-level tests with a fake clock, so "time passes" without
 * waiting: `clock.today` is what the service thinks today is.
 */
let db: Database.Database;
const clock = { today: "2026-01-15" };
let service: RecurringExpenseService;

function seed() {
  const insertUser = db.prepare("INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, 'x')");
  insertUser.run("u-a", "a@x.com", "Asha");
  insertUser.run("u-b", "b@x.com", "Bilal");
  insertUser.run("u-c", "c@x.com", "Chen");
  db.prepare("INSERT INTO groups (id, name, created_by) VALUES ('g1', 'Flat', 'u-a')").run();
  const insertMember = db.prepare("INSERT INTO group_members (id, group_id, user_id, role) VALUES (?, 'g1', ?, ?)");
  insertMember.run("m-a", "u-a", "owner");
  insertMember.run("m-b", "u-b", "member");
  insertMember.run("m-c", "u-c", "member");
}

function rent(overrides: Partial<CreateRecurringInput> = {}): CreateRecurringInput {
  return {
    description: "Rent",
    amount: 3000000,
    currency: "INR",
    paidBy: "u-a",
    frequency: "monthly",
    interval: 1,
    startDate: "2026-01-01",
    split: { splitType: "equal", participants: [{ userId: "u-a" }, { userId: "u-b" }, { userId: "u-c" }] },
    ...overrides,
  };
}

function expenseDates(recurringId: string): string[] {
  return (
    db
      .prepare("SELECT expense_date FROM expenses WHERE recurring_id = ? ORDER BY expense_date")
      .all(recurringId) as Array<{ expense_date: string }>
  ).map((r) => r.expense_date);
}

beforeEach(() => {
  db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  runMigrations(db);
  seed();
  clock.today = "2026-01-15";
  service = new RecurringExpenseService(db, () => clock.today);
});

describe("RecurringExpenseService", () => {
  it("creates the occurrences already due when a schedule is set up", () => {
    const { recurring, generated } = service.create("g1", "u-a", rent({ startDate: "2025-11-30" }));
    expect(generated.map((e) => e.date)).toEqual(["2025-11-30", "2025-12-30"]);
    expect(generated.every((e) => e.recurringId === recurring.id)).toBe(true);
    expect(generated[0].participants.map((p) => p.amount)).toEqual([1000000, 1000000, 1000000]);
    expect(recurring.nextDate).toBe("2026-01-30");
    expect(recurring.occurrencesGenerated).toBe(2);
  });

  it("creates nothing yet for a schedule starting in the future", () => {
    const { recurring, generated } = service.create("g1", "u-a", rent({ startDate: "2026-02-01" }));
    expect(generated).toEqual([]);
    expect(recurring.nextDate).toBe("2026-02-01");
  });

  it("catches up on everything that fell due while nobody looked", () => {
    const { recurring } = service.create("g1", "u-a", rent({ startDate: "2026-01-31" }));
    expect(expenseDates(recurring.id)).toEqual([]);

    clock.today = "2026-05-01";
    const results = service.processDue();
    expect(results).toHaveLength(1);
    expect(expenseDates(recurring.id)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
  });

  it("never creates the same occurrence twice", () => {
    const { recurring } = service.create("g1", "u-a", rent());
    service.processDue();
    service.processDue("g1");
    expect(expenseDates(recurring.id)).toEqual(["2026-01-01"]);
    expect(service.processDue()).toEqual([]);
  });

  it("stops at the end date", () => {
    const { recurring } = service.create(
      "g1",
      "u-a",
      rent({ frequency: "weekly", startDate: "2026-01-01", endDate: "2026-01-20" })
    );
    clock.today = "2026-03-01";
    service.processDue();
    expect(expenseDates(recurring.id)).toEqual(["2026-01-01", "2026-01-08", "2026-01-15"]);
    expect(service.get("g1", recurring.id, "u-a").nextDate).toBeNull();
  });

  it("creates at most MAX_OCCURRENCES_PER_RUN per pass and carries on next time", () => {
    const { recurring } = service.create("g1", "u-a", rent({ frequency: "weekly", startDate: "2026-01-01" }));
    expect(expenseDates(recurring.id)).toHaveLength(3);

    // Two years with nobody opening the group (e.g. the server was off).
    clock.today = "2027-12-30";
    const [first] = service.processDue();
    expect(first.created).toHaveLength(MAX_OCCURRENCES_PER_RUN);
    service.processDue();
    const dates = expenseDates(recurring.id);
    expect(dates).toHaveLength(105);
    expect(dates.at(-1)).toBe("2027-12-30");
  });

  it("pauses itself when someone in the split leaves, instead of failing every time", () => {
    const { recurring } = service.create("g1", "u-a", rent({ startDate: "2026-02-01" }));
    db.prepare("DELETE FROM group_members WHERE user_id = 'u-c'").run();

    clock.today = "2026-03-01";
    const [result] = service.processDue();
    expect(result.paused).toBe(true);
    expect(result.created).toEqual([]);
    const after = service.get("g1", recurring.id, "u-a");
    expect(after.active).toBe(false);
    expect(after.pausedReason).toBe(MEMBER_LEFT_REASON);

    expect(() => service.setActive("g1", recurring.id, "u-a", true)).toThrow(/left the group/);
  });

  it("resuming skips what was missed while paused", () => {
    const { recurring } = service.create("g1", "u-b", rent({ paidBy: "u-b" }));
    service.setActive("g1", recurring.id, "u-b", false);

    clock.today = "2026-04-10";
    expect(service.processDue()).toEqual([]);

    const resumed = service.setActive("g1", recurring.id, "u-b", true);
    expect(resumed.generated).toEqual([]);
    expect(resumed.recurring.nextDate).toBe("2026-05-01");
    expect(expenseDates(recurring.id)).toEqual(["2026-01-01"]);
  });

  it("resuming on an occurrence day creates today's expense", () => {
    const { recurring } = service.create("g1", "u-a", rent());
    service.setActive("g1", recurring.id, "u-a", false);
    clock.today = "2026-03-01";
    const resumed = service.setActive("g1", recurring.id, "u-a", true);
    expect(resumed.generated.map((e) => e.date)).toEqual(["2026-03-01"]);
  });

  it("deleting a schedule keeps the expenses it already made", () => {
    const { recurring } = service.create("g1", "u-a", rent({ startDate: "2025-12-01" }));
    service.delete("g1", recurring.id, "u-a");
    const kept = db.prepare("SELECT COUNT(*) AS c FROM expenses WHERE group_id = 'g1'").get() as { c: number };
    expect(kept.c).toBe(2);
    const linked = db
      .prepare("SELECT COUNT(*) AS c FROM expenses WHERE recurring_id IS NOT NULL")
      .get() as { c: number };
    expect(linked.c).toBe(0);
  });

  it("only the creator or the group owner can pause or delete", () => {
    const { recurring } = service.create("g1", "u-b", rent({ paidBy: "u-b" }));
    expect(() => service.setActive("g1", recurring.id, "u-c", false)).toThrow(/Only the person/);
    expect(() => service.delete("g1", recurring.id, "u-c")).toThrow(/Only the person/);
    // The owner (u-a) can.
    expect(service.setActive("g1", recurring.id, "u-a", false).recurring.active).toBe(false);
  });

  it("rejects a bad split up front", () => {
    expect(() =>
      service.create(
        "g1",
        "u-a",
        rent({ split: { splitType: "exact", participants: [{ userId: "u-a", amount: 1 }] } })
      )
    ).toThrow(/must add up|sum/i);
  });

  it("rejects a start date more than a year back", () => {
    expect(() => service.create("g1", "u-a", rent({ startDate: "2024-12-01" }))).toThrow(/at most a year ago/);
  });

  it("rejects people outside the group", () => {
    db.prepare("INSERT INTO users (id, email, name, password_hash) VALUES ('u-x', 'x@x.com', 'X', 'x')").run();
    expect(() => service.create("g1", "u-a", rent({ paidBy: "u-x" }))).toThrow(/belong to the group/);
    expect(() => service.create("g1", "u-x", rent())).toThrow(/Group not found/);
  });
});
