import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useAsync } from "../hooks/useAsync";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { getGroup, listMembers } from "../services/groups";
import { listExpenses } from "../services/expenses";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { ExpenseRow } from "../components/ExpenseRow";
import { LoadingState } from "../components/LoadingState";
import { formatCurrency } from "../utils/currency";
import {
  categoriesOf,
  filterExpenses,
  FORMER,
  SORTS,
  type ExpenseFilters,
  type ExpenseSort,
} from "../utils/expenseFilters";

const PAGE_SIZE = 50;

async function fetchExpenses(groupId: string) {
  const [{ group }, { members }, { expenses }] = await Promise.all([
    getGroup(groupId),
    listMembers(groupId),
    listExpenses(groupId),
  ]);
  return { group, members, expenses };
}

/** Every expense in a group, with search and filters. */
export function Expenses() {
  const { groupId } = useParams<{ groupId: string }>();
  const { data, loading, error, refetch } = useAsync(() => fetchExpenses(groupId!), [groupId]);
  useLiveRefresh(refetch, groupId);

  // Filters live in the URL, so opening an expense and coming back keeps them.
  const [params, setParams] = useSearchParams();
  // The search box also has its own state: the router updates the URL a
  // moment later, which made fast typing lose letters.
  const [q, setQ] = useState(() => params.get("q") ?? "");
  const [shown, setShown] = useState(PAGE_SIZE);

  if (loading) return <LoadingState label="Loading expenses…" />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;
  if (!data) return null;

  const { group, members, expenses } = data;
  const get = (key: string) => params.get(key) ?? "";
  const filters: ExpenseFilters = {
    q,
    payer: get("payer"),
    category: get("category"),
    from: get("from"),
    to: get("to"),
    sort: Object.hasOwn(SORTS, get("sort")) ? (get("sort") as ExpenseSort) : "newest",
  };
  const filtering = !!(filters.q.trim() || filters.payer || filters.category || filters.from || filters.to);

  function change(key: keyof ExpenseFilters, value: string) {
    setShown(PAGE_SIZE);
    if (key === "q") setQ(value);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value && !(key === "sort" && value === "newest")) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true }
    );
  }

  function clearFilters() {
    setShown(PAGE_SIZE);
    setQ("");
    setParams(filters.sort === "newest" ? {} : { sort: filters.sort }, { replace: true });
  }

  const nameByUser = new Map(members.map((m) => [m.userId, m.name]));
  const matches = filterExpenses(expenses, filters, nameByUser);
  const total = matches.reduce((sum, e) => sum + e.amount, 0);
  const hasFormerPayer = expenses.some((e) => !nameByUser.has(e.paidBy));

  return (
    <div className="page">
      <Link to={`/groups/${groupId}`} className="back-link">
        ← {group.name}
      </Link>
      <div className="page-header">
        <div>
          <h1>Expenses</h1>
          <p className="muted">Everything recorded in {group.name}.</p>
        </div>
        <div className="page-actions">
          <Link to={`/groups/${groupId}/expenses/new`} className="btn btn-primary">
            + Add expense
          </Link>
        </div>
      </div>

      {expenses.length === 0 ? (
        <EmptyState icon="🧾" title="No expenses yet">
          <p>Once someone adds an expense, you can find it here.</p>
        </EmptyState>
      ) : (
        <>
          <section className="card expense-filters" aria-label="Filters">
            <label className="field expense-search">
              Search
              <input
                type="search"
                value={filters.q}
                onChange={(e) => change("q", e.target.value)}
                placeholder="Title, notes, person or amount"
              />
            </label>
            <label className="field">
              Paid by
              <select value={filters.payer} onChange={(e) => change("payer", e.target.value)}>
                <option value="">Anyone</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
                {hasFormerPayer && <option value={FORMER}>Former members</option>}
              </select>
            </label>
            <label className="field">
              Category
              <select value={filters.category} onChange={(e) => change("category", e.target.value)}>
                <option value="">Any</option>
                {categoriesOf(expenses).map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              From
              <input type="date" value={filters.from} onChange={(e) => change("from", e.target.value)} />
            </label>
            <label className="field">
              To
              <input type="date" value={filters.to} onChange={(e) => change("to", e.target.value)} />
            </label>
            <label className="field">
              Sort
              <select value={filters.sort} onChange={(e) => change("sort", e.target.value)}>
                {Object.entries(SORTS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </section>

          <section className="card">
            <div className="card-header">
              <p aria-live="polite">
                {filtering ? `${matches.length} of ${expenses.length}` : expenses.length}{" "}
                {expenses.length === 1 ? "expense" : "expenses"} ·{" "}
                <strong className="amount">{formatCurrency(total)}</strong>
              </p>
              {filtering && (
                <button type="button" className="btn-ghost btn-sm" onClick={clearFilters}>
                  Clear filters
                </button>
              )}
            </div>
            {matches.length === 0 ? (
              <EmptyState icon="🔍" title="No expenses match">
                <p>Try a different search, or clear the filters.</p>
              </EmptyState>
            ) : (
              <ul className="list">
                {matches.slice(0, shown).map((expense) => (
                  <ExpenseRow
                    key={expense.id}
                    expense={expense}
                    payer={nameByUser.get(expense.paidBy)}
                    showCategory
                  />
                ))}
              </ul>
            )}
            {matches.length > shown && (
              <button type="button" className="btn-sm" onClick={() => setShown((n) => n + PAGE_SIZE)}>
                Show more ({matches.length - shown} left)
              </button>
            )}
          </section>
        </>
      )}
    </div>
  );
}
