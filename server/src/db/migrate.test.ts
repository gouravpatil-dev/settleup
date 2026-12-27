import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { runMigrations } from "./migrate.js";

function freshDb() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  return db;
}

describe("runMigrations", () => {
  it("creates the expected Phase 1 tables", () => {
    const db = freshDb();
    runMigrations(db);

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => (row as { name: string }).name)
      .sort();

    expect(tables).toEqual(
      expect.arrayContaining(["users", "groups", "group_members", "sessions", "migrations"])
    );
  });

  it("is idempotent — running twice does not error or duplicate", () => {
    const db = freshDb();
    runMigrations(db);
    const countAfterFirst = (
      db.prepare("SELECT COUNT(*) as c FROM migrations").get() as { c: number }
    ).c;

    runMigrations(db); // should no-op, not throw or reapply

    const countAfterSecond = (
      db.prepare("SELECT COUNT(*) as c FROM migrations").get() as { c: number }
    ).c;

    expect(countAfterFirst).toBeGreaterThan(0);
    expect(countAfterSecond).toBe(countAfterFirst);
  });

  it("enforces unique membership per (group_id, user_id)", () => {
    const db = freshDb();
    runMigrations(db);

    db.prepare("INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?)").run(
      "u1",
      "a@example.com",
      "Alice",
      "hash"
    );
    db.prepare("INSERT INTO groups (id, name, created_by) VALUES (?, ?, ?)").run(
      "g1",
      "Trip",
      "u1"
    );
    db.prepare(
      "INSERT INTO group_members (id, group_id, user_id) VALUES (?, ?, ?)"
    ).run("m1", "g1", "u1");

    expect(() =>
      db
        .prepare("INSERT INTO group_members (id, group_id, user_id) VALUES (?, ?, ?)")
        .run("m2", "g1", "u1")
    ).toThrow();
  });

  it("Phase 12: adds receipts, recurring schedules, and blocks a duplicate occurrence", () => {
    const db = freshDb();
    runMigrations(db);
    db.prepare("INSERT INTO users (id, email, name, password_hash) VALUES ('u1', 'a@x.com', 'A', 'h')").run();
    db.prepare("INSERT INTO groups (id, name, created_by) VALUES ('g1', 'Flat', 'u1')").run();
    db.prepare(
      `INSERT INTO recurring_expenses (id, group_id, description, amount, paid_by, split_type,
         participants_json, frequency, start_date, created_by)
       VALUES ('r1', 'g1', 'Rent', 100, 'u1', 'equal', '[]', 'monthly', '2026-01-01', 'u1')`
    ).run();
    const insertExpense = db.prepare(
      `INSERT INTO expenses (id, group_id, description, amount, paid_by, split_type, expense_date, occurrence_date, recurring_id)
       VALUES (?, 'g1', 'Rent', 100, 'u1', 'equal', '2026-01-01', '2026-01-01', ?)`
    );
    insertExpense.run("e1", "r1");
    expect(() => insertExpense.run("e2", "r1")).toThrow(/UNIQUE/);
    // Ordinary expenses on the same day are unaffected.
    insertExpense.run("e3", null);
    insertExpense.run("e4", null);

    db.prepare(
      "INSERT INTO expense_receipts (expense_id, mime_type, size_bytes, data, uploaded_by) VALUES ('e1', 'image/png', 1, x'00', 'u1')"
    ).run();
    db.prepare("DELETE FROM recurring_expenses WHERE id = 'r1'").run();
    const e1 = db.prepare("SELECT recurring_id FROM expenses WHERE id = 'e1'").get() as { recurring_id: string | null };
    expect(e1.recurring_id).toBeNull();
    db.prepare("DELETE FROM expenses WHERE id = 'e1'").run();
    expect((db.prepare("SELECT COUNT(*) AS c FROM expense_receipts").get() as { c: number }).c).toBe(0);
  });

  it("Phase 16: existing recurring expenses keep their occurrence day and get their creator", () => {
    const db = freshDb();
    runMigrations(db);
    // Rewind to just before the Phase 16 migration.
    db.exec(`
      DROP INDEX idx_expenses_recurring_occurrence;
      ALTER TABLE expenses DROP COLUMN occurrence_date;
      ALTER TABLE expenses DROP COLUMN created_by;
      CREATE UNIQUE INDEX idx_expenses_recurring_occurrence
        ON expenses(recurring_id, expense_date) WHERE recurring_id IS NOT NULL;
      DELETE FROM migrations WHERE id = '0007_expense_editing';
      INSERT INTO users (id, email, name, password_hash) VALUES ('u1', 'a@x.com', 'A', 'h');
      INSERT INTO groups (id, name, created_by) VALUES ('g1', 'Flat', 'u1');
      INSERT INTO recurring_expenses (id, group_id, description, amount, paid_by, split_type,
         participants_json, frequency, start_date, created_by)
       VALUES ('r1', 'g1', 'Rent', 100, 'u1', 'equal', '[]', 'monthly', '2026-01-01', 'u1');
      INSERT INTO expenses (id, group_id, description, amount, paid_by, split_type, expense_date, recurring_id)
       VALUES ('e1', 'g1', 'Rent', 100, 'u1', 'equal', '2026-01-01', 'r1'),
              ('e2', 'g1', 'Tea', 100, 'u1', 'equal', '2026-01-01', NULL);
    `);
    runMigrations(db);
    expect(db.prepare("SELECT id, created_by, occurrence_date FROM expenses ORDER BY id").all()).toEqual([
      { id: "e1", created_by: "u1", occurrence_date: "2026-01-01" },
      { id: "e2", created_by: null, occurrence_date: null },
    ]);
  });
});
