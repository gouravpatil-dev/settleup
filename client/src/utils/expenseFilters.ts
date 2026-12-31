import type { Expense } from "../types";
import { toMajorUnits } from "./currency";

export const SORTS = {
  newest: "Newest first",
  oldest: "Oldest first",
  largest: "Largest first",
} as const;
export type ExpenseSort = keyof typeof SORTS;

/** Filter value for everyone who has left the group: they all show as "Former member". */
export const FORMER = "former";
/** Filter value for expenses without a category. No real one matches: they're trimmed. */
export const NO_CATEGORY = " ";

/** Empty string means "any". Dates are YYYY-MM-DD and included. */
export interface ExpenseFilters {
  q: string;
  payer: string;
  category: string;
  from: string;
  to: string;
  sort: ExpenseSort;
}

/** Same category however it was typed, e.g. "food" and "Food ". */
const categoryKey = (category: string | null) => category?.trim().toLowerCase() || NO_CATEGORY;

/** Every category in use, once each, A to Z. */
export function categoriesOf(expenses: Expense[]): Array<{ value: string; label: string }> {
  const labels = new Map<string, string>();
  for (const e of expenses) {
    const key = categoryKey(e.category);
    if (!labels.has(key)) labels.set(key, key === NO_CATEGORY ? "No category" : e.category!.trim());
  }
  return [...labels]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) =>
      a.value === NO_CATEGORY ? 1 : b.value === NO_CATEGORY ? -1 : a.label.localeCompare(b.label)
    );
}

/**
 * The expenses that match, in the chosen order. `expenses` must be newest
 * first, as the server sends them. Every word of the search has to appear
 * somewhere in the title, category, notes, payer's name or amount.
 */
export function filterExpenses(
  expenses: Expense[],
  filters: ExpenseFilters,
  nameByUser: Map<string, string>
): Expense[] {
  const words = filters.q.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = expenses.filter((e) => {
    if (filters.payer === FORMER ? nameByUser.has(e.paidBy) : filters.payer && e.paidBy !== filters.payer) {
      return false;
    }
    if (filters.category && categoryKey(e.category) !== filters.category) return false;
    if (filters.from && e.date < filters.from) return false;
    if (filters.to && e.date > filters.to) return false;
    const text = [
      e.description,
      e.category,
      e.notes,
      nameByUser.get(e.paidBy) ?? "Former member",
      toMajorUnits(e.amount).toFixed(2),
    ]
      .join("\n")
      .toLowerCase();
    // "1,200" finds 1200.00
    return words.every((w) => text.includes(w) || text.includes(w.replace(/[₹,]/g, "") || w));
  });
  if (filters.sort === "oldest") return matches.reverse();
  if (filters.sort === "largest") return matches.sort((a, b) => b.amount - a.amount);
  return matches;
}
