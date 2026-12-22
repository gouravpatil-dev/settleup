import type Database from "better-sqlite3";
import { RecurringExpenseService } from "../services/RecurringExpenseService.js";
import { UserRepository } from "../repositories/UserRepository.js";
import { GroupRepository } from "../repositories/GroupRepository.js";
import { realtimeBus } from "../realtime/groupEvents.js";

/**
 * Creates every recurring expense that has fallen due (for one group,
 * or all groups) and tells the group's members. The "actor" on the
 * notification is the person who set the schedule up.
 *
 * Never throws: a failure here must not break the request that
 * happened to trigger it. Returns how many expenses were created.
 */
export function runDueRecurringExpenses(db: Database.Database, groupId?: string): number {
  try {
    const results = new RecurringExpenseService(db).processDue(groupId);
    if (results.length === 0) return 0;

    const users = new UserRepository(db);
    const groups = new GroupRepository(db);
    let total = 0;

    for (const { recurring, created, paused } of results) {
      total += created.length;
      const creator = users.findById(recurring.created_by);
      const group = groups.findById(recurring.group_id);
      if (!group) continue;
      const base = {
        groupId: group.id,
        groupName: group.name,
        actor: { id: recurring.created_by, name: creator?.name ?? "A member" },
      };

      if (created.length === 1) {
        const e = created[0];
        realtimeBus.publishGroupEvent({
          ...base,
          type: "expense.created",
          expense: { id: e.id, description: e.description, amount: e.amount, currency: e.currency },
        });
      } else if (created.length > 1) {
        realtimeBus.publishGroupEvent({
          ...base,
          type: "recurring.generated",
          recurring: {
            id: recurring.id,
            description: recurring.description,
            amount: recurring.amount,
            count: created.length,
          },
        });
      }
      if (paused) {
        realtimeBus.publishGroupEvent({
          ...base,
          type: "recurring.updated",
          recurring: { id: recurring.id, description: recurring.description, amount: recurring.amount },
        });
      }
    }
    return total;
  } catch (err) {
    console.error("Failed to create due recurring expenses", err);
    return 0;
  }
}

/** Runs once now and then every `intervalMs`. Returns a stop function. */
export function startRecurringScheduler(db: Database.Database, intervalMs = 60 * 60 * 1000): () => void {
  const created = runDueRecurringExpenses(db);
  if (created > 0) console.log(`Created ${created} due recurring expense(s)`);
  const timer = setInterval(() => {
    const n = runDueRecurringExpenses(db);
    if (n > 0) console.log(`Created ${n} due recurring expense(s)`);
  }, intervalMs);
  // Don't keep the process alive just for this.
  timer.unref();
  return () => clearInterval(timer);
}
