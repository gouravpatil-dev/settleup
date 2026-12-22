import { apiFetch } from "./api";
import type { CreateExpenseInput } from "./expenses";
import type { Expense, RecurringExpense, RecurringFrequency } from "../types";

export interface CreateRecurringInput extends Omit<CreateExpenseInput, "date"> {
  frequency: RecurringFrequency;
  interval?: number;
  startDate: string;
  endDate?: string;
}

export interface RecurringChange {
  recurring: RecurringExpense;
  /** Expenses created straight away because they were already due. */
  generated: Expense[];
}

export function listRecurring(groupId: string): Promise<{ recurring: RecurringExpense[] }> {
  return apiFetch(`/groups/${groupId}/recurring`);
}

export function createRecurring(groupId: string, input: CreateRecurringInput): Promise<RecurringChange> {
  return apiFetch(`/groups/${groupId}/recurring`, { method: "POST", body: JSON.stringify(input) });
}

export function setRecurringActive(
  groupId: string,
  recurringId: string,
  active: boolean
): Promise<RecurringChange> {
  return apiFetch(`/groups/${groupId}/recurring/${recurringId}`, {
    method: "PATCH",
    body: JSON.stringify({ active }),
  });
}

export function deleteRecurring(groupId: string, recurringId: string): Promise<void> {
  return apiFetch(`/groups/${groupId}/recurring/${recurringId}`, { method: "DELETE" });
}
