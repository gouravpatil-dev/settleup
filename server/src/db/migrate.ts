import type Database from "better-sqlite3";

interface Migration {
  id: string;
  up: (db: Database.Database) => void;
}

/**
 * Migrations are plain functions, applied in order, tracked in a
 * `migrations` table so re-running init() is idempotent. Amounts are
 * stored as integer minor units (paise) everywhere — never REAL —
 * to avoid floating-point currency bugs later (Phase 4).
 */
const migrations: Migration[] = [
  {
    id: "0001_init",
    up: (db) => {
      db.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE groups (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          created_by TEXT NOT NULL REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE group_members (
          id TEXT PRIMARY KEY,
          group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
          joined_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (group_id, user_id)
        );

        CREATE INDEX idx_group_members_group_id ON group_members(group_id);
        CREATE INDEX idx_group_members_user_id ON group_members(user_id);
        CREATE INDEX idx_groups_created_by ON groups(created_by);
      `);
    },
  },
  {
    id: "0002_sessions",
    up: (db) => {
      db.exec(`
        CREATE TABLE sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX idx_sessions_user_id ON sessions(user_id);
        CREATE INDEX idx_sessions_expires_at ON sessions(expires_at);
      `);
    },
  },
  {
    id: "0003_expenses",
    up: (db) => {
      db.exec(`
        CREATE TABLE expenses (
          id TEXT PRIMARY KEY,
          group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
          description TEXT NOT NULL,
          amount INTEGER NOT NULL CHECK (amount > 0),
          currency TEXT NOT NULL DEFAULT 'INR',
          paid_by TEXT NOT NULL REFERENCES users(id),
          split_type TEXT NOT NULL CHECK (split_type IN ('equal', 'exact', 'percentage', 'shares')),
          expense_date TEXT NOT NULL,
          category TEXT,
          notes TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE expense_participants (
          id TEXT PRIMARY KEY,
          expense_id TEXT NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id),
          share_amount INTEGER NOT NULL CHECK (share_amount >= 0),
          percentage REAL,
          shares INTEGER,
          UNIQUE (expense_id, user_id)
        );

        CREATE INDEX idx_expenses_group_id ON expenses(group_id);
        CREATE INDEX idx_expenses_paid_by ON expenses(paid_by);
        CREATE INDEX idx_expense_participants_expense_id ON expense_participants(expense_id);
        CREATE INDEX idx_expense_participants_user_id ON expense_participants(user_id);
      `);
    },
  },
  {
    id: "0004_settlements",
    up: (db) => {
      db.exec(`
        CREATE TABLE settlements (
          id TEXT PRIMARY KEY,
          group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
          from_user_id TEXT NOT NULL REFERENCES users(id),
          to_user_id TEXT NOT NULL REFERENCES users(id),
          amount INTEGER NOT NULL CHECK (amount > 0),
          settled_date TEXT NOT NULL,
          note TEXT,
          recorded_by TEXT NOT NULL REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          CHECK (from_user_id != to_user_id)
        );

        CREATE INDEX idx_settlements_group_id ON settlements(group_id);
      `);
    },
  },
  {
    // Phase 12: receipts and recurring expenses.
    id: "0005_receipts_recurring",
    up: (db) => {
      db.exec(`
        -- One receipt per expense, stored in the database itself so the
        -- app stays a single process with a single file to back up.
        CREATE TABLE expense_receipts (
          expense_id TEXT PRIMARY KEY REFERENCES expenses(id) ON DELETE CASCADE,
          mime_type TEXT NOT NULL,
          size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
          data BLOB NOT NULL,
          uploaded_by TEXT NOT NULL REFERENCES users(id),
          uploaded_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE recurring_expenses (
          id TEXT PRIMARY KEY,
          group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
          description TEXT NOT NULL,
          amount INTEGER NOT NULL CHECK (amount > 0),
          currency TEXT NOT NULL DEFAULT 'INR',
          paid_by TEXT NOT NULL REFERENCES users(id),
          split_type TEXT NOT NULL CHECK (split_type IN ('equal', 'exact', 'percentage', 'shares')),
          participants_json TEXT NOT NULL,
          category TEXT,
          notes TEXT,
          frequency TEXT NOT NULL CHECK (frequency IN ('weekly', 'monthly', 'yearly')),
          interval_count INTEGER NOT NULL DEFAULT 1 CHECK (interval_count BETWEEN 1 AND 12),
          start_date TEXT NOT NULL,
          end_date TEXT,
          -- Occurrence n falls on start_date + n intervals. Counting
          -- occurrences (instead of adding a month to the last date)
          -- keeps "the 31st" on the 31st after a short month.
          occurrences_generated INTEGER NOT NULL DEFAULT 0,
          next_date TEXT,
          active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
          paused_reason TEXT,
          created_by TEXT NOT NULL REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX idx_recurring_expenses_group_id ON recurring_expenses(group_id);
        CREATE INDEX idx_recurring_expenses_due ON recurring_expenses(active, next_date);

        ALTER TABLE expenses ADD COLUMN recurring_id TEXT
          REFERENCES recurring_expenses(id) ON DELETE SET NULL;

        -- A schedule can never create the same occurrence twice.
        CREATE UNIQUE INDEX idx_expenses_recurring_occurrence
          ON expenses(recurring_id, expense_date) WHERE recurring_id IS NOT NULL;
      `);
    },
  },
  {
    // Phase 14: pairs of members who shouldn't be asked to pay each other.
    id: "0006_payment_rules",
    up: (db) => {
      db.exec(`
        -- A rule works in both directions, so each pair is stored once,
        -- smaller id first. Referencing the memberships (not the users)
        -- drops a person's rules when they leave the group.
        CREATE TABLE payment_rules (
          id TEXT PRIMARY KEY,
          group_id TEXT NOT NULL,
          user_a TEXT NOT NULL,
          user_b TEXT NOT NULL,
          created_by TEXT NOT NULL REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          CHECK (user_a < user_b),
          UNIQUE (group_id, user_a, user_b),
          FOREIGN KEY (group_id, user_a) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE,
          FOREIGN KEY (group_id, user_b) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE
        );

        CREATE INDEX idx_payment_rules_user_b ON payment_rules(group_id, user_b);
      `);
    },
  },
  {
    // Phase 16: editing and deleting expenses.
    id: "0007_expense_editing",
    up: (db) => {
      db.exec(`
        -- Who added the expense, so they can change it later. Unknown
        -- (NULL) for ordinary expenses added before this migration.
        ALTER TABLE expenses ADD COLUMN created_by TEXT REFERENCES users(id);
        UPDATE expenses SET created_by =
          (SELECT r.created_by FROM recurring_expenses r WHERE r.id = expenses.recurring_id)
          WHERE recurring_id IS NOT NULL;

        -- The scheduled day an expense was created for. expense_date can
        -- now be edited, so it no longer says which occurrence this is.
        ALTER TABLE expenses ADD COLUMN occurrence_date TEXT;
        UPDATE expenses SET occurrence_date = expense_date WHERE recurring_id IS NOT NULL;

        DROP INDEX idx_expenses_recurring_occurrence;
        CREATE UNIQUE INDEX idx_expenses_recurring_occurrence
          ON expenses(recurring_id, occurrence_date) WHERE recurring_id IS NOT NULL;
      `);
    },
  },
  {
    // Phase 17: invite links and password reset.
    id: "0008_invites_password_reset",
    up: (db) => {
      db.exec(`
        -- At most one live link per group. The token is kept readable so
        -- the owner can come back and copy the same link again.
        CREATE TABLE group_invites (
          group_id TEXT PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
          token TEXT NOT NULL UNIQUE,
          created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- Only a hash: a reset link is as good as a password, so reading
        -- the database must not be enough to use one.
        CREATE TABLE password_reset_tokens (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX idx_password_reset_tokens_user_id ON password_reset_tokens(user_id);
      `);
    },
  },
  {
    // Activity history: the live notifications, kept.
    id: "0009_group_activity",
    up: (db) => {
      db.exec(`
        -- seq gives the exact order; two events can share a timestamp.
        -- The event is stored as it was sent, names included, so an entry
        -- still reads correctly after the expense or person is gone.
        CREATE TABLE group_activity (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
          event_json TEXT NOT NULL
        );

        CREATE INDEX idx_group_activity_group ON group_activity(group_id, seq);
      `);
    },
  },
];

export function runMigrations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const applied = new Set(
    db.prepare("SELECT id FROM migrations").all().map((row) => (row as { id: string }).id)
  );

  for (const migration of migrations) {
    if (applied.has(migration.id)) continue;
    const runMigration = db.transaction(() => {
      migration.up(db);
      db.prepare("INSERT INTO migrations (id) VALUES (?)").run(migration.id);
    });
    runMigration();
    console.log(`Applied migration: ${migration.id}`);
  }
}
