import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useAsync } from "../hooks/useAsync";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { getGroup } from "../services/groups";
import { getGroupAnalytics } from "../services/analytics";
import { LoadingState } from "../components/LoadingState";
import { ErrorState } from "../components/ErrorState";
import { EmptyState } from "../components/EmptyState";
import { Avatar } from "../components/Avatar";
import { formatCurrency } from "../utils/currency";
import { formatDate } from "../utils/date";
import { barWidth, formatMonthLong, formatMonthShort, formatPercent } from "../utils/analytics";
import type { CategorySpend, MemberSpend, MonthlySpend } from "../types";

async function fetchAnalyticsPageData(groupId: string) {
  const [groupRes, analyticsRes] = await Promise.all([
    getGroup(groupId),
    getGroupAnalytics(groupId),
  ]);
  return { group: groupRes.group, analytics: analyticsRes.analytics };
}

function signed(amount: number): string {
  if (amount === 0) return "Settled";
  return amount > 0 ? `+${formatCurrency(amount)}` : `−${formatCurrency(-amount)}`;
}

/**
 * Spending per month as columns. One series, so one hue and no legend;
 * every column has a hover tooltip, and the same numbers are available
 * as a table for screen readers and anyone who prefers exact figures.
 */
function MonthlyChart({ months }: { months: MonthlySpend[] }) {
  const [showTable, setShowTable] = useState(false);
  const max = Math.max(0, ...months.map((m) => m.total));
  const peak = months.find((m) => m.total === max);

  return (
    <section className="card" aria-labelledby="monthly-heading">
      <div className="card-header">
        <div>
          <h2 id="monthly-heading">Spending by month</h2>
          {peak && months.length > 1 && (
            <p>
              Busiest month: {formatMonthLong(peak.month)} ({formatCurrency(peak.total)})
            </p>
          )}
        </div>
        <button type="button" className="btn btn-sm" onClick={() => setShowTable((v) => !v)}>
          {showTable ? "Show chart" : "Show as table"}
        </button>
      </div>

      {showTable ? (
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col" className="num">
                Expenses
              </th>
              <th scope="col" className="num">
                Spent
              </th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month}>
                <td>{formatMonthLong(m.month)}</td>
                <td className="num">{m.count}</td>
                <td className="num">{formatCurrency(m.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="month-chart" role="img" aria-label="Spending by month column chart">
          {months.map((m) => {
            const label = `${formatMonthLong(m.month)}: ${formatCurrency(m.total)} across ${m.count} ${m.count === 1 ? "expense" : "expenses"}`;
            return (
              <div key={m.month} className="month-col" title={label} data-testid="month-col">
                <span className="month-value">{m.total > 0 ? formatCurrency(m.total) : ""}</span>
                <div className="month-bar-track">
                  <div className="month-bar" style={{ height: `${barWidth(m.total, max)}%` }} />
                </div>
                <span className="month-label">{formatMonthShort(m.month)}</span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function CategoryBreakdown({ categories, total }: { categories: CategorySpend[]; total: number }) {
  const max = Math.max(0, ...categories.map((c) => c.total));
  return (
    <section className="card" aria-labelledby="category-heading">
      <div className="card-header">
        <div>
          <h2 id="category-heading">Spending by category</h2>
          <p>Categories are matched ignoring capitalisation.</p>
        </div>
      </div>
      <ul className="hbar-list">
        {categories.map((c) => (
          <li
            key={c.category}
            className="hbar-row"
            title={`${c.category}: ${formatCurrency(c.total)} (${formatPercent(c.total, total)}) across ${c.count} ${c.count === 1 ? "expense" : "expenses"}`}
          >
            <div className="hbar-head">
              <span className="hbar-name">{c.category}</span>
              <span className="hbar-value">
                {formatCurrency(c.total)}{" "}
                <span className="muted">· {formatPercent(c.total, total)}</span>
              </span>
            </div>
            <div className="hbar-track">
              <div className="hbar-fill" style={{ width: `${barWidth(c.total, max)}%` }} />
            </div>
            <span className="small muted">
              {c.count} {c.count === 1 ? "expense" : "expenses"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Who paid vs who consumed. Two series (paid, share), so there's a
 * legend and the exact figures sit right beside each pair of bars:
 * identity never depends on colour alone.
 */
function MemberBreakdown({ members, myId }: { members: MemberSpend[]; myId?: string }) {
  const max = Math.max(0, ...members.flatMap((m) => [m.paid, m.share]));
  return (
    <section className="card" aria-labelledby="member-heading">
      <div className="card-header">
        <div>
          <h2 id="member-heading">Who paid, who spent</h2>
          <p>
            "Paid" is what someone put on their card; "Their share" is what they actually consumed.
            The difference, after settlements, is their balance.
          </p>
        </div>
      </div>
      <div className="chart-legend" aria-hidden="true">
        <span>
          <i className="legend-swatch series-paid" /> Paid
        </span>
        <span>
          <i className="legend-swatch series-share" /> Their share
        </span>
      </div>
      <div className="table-scroll">
        <table className="data-table member-table">
          <thead>
            <tr>
              <th scope="col">Member</th>
              <th scope="col" className="num">
                Paid
              </th>
              <th scope="col" className="num">
                Their share
              </th>
              <th scope="col" className="num">
                Balance
              </th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const name = m.name ?? "Former member";
              const isMe = m.userId === myId;
              return (
                <tr key={m.userId} className={isMe ? "row-me" : undefined} data-testid="member-row">
                  <th scope="row">
                    <div className="member-cell">
                      <Avatar name={name} seed={m.userId} size="sm" />
                      <div>
                        <div>
                          {name}
                          {isMe && <span className="badge badge-primary">You</span>}
                          {!m.isMember && <span className="badge">Left group</span>}
                        </div>
                        <div className="pair-bars" aria-hidden="true">
                          <div
                            className="pair-bar series-paid"
                            style={{ width: `${barWidth(m.paid, max)}%` }}
                            title={`Paid ${formatCurrency(m.paid)}`}
                          />
                          <div
                            className="pair-bar series-share"
                            style={{ width: `${barWidth(m.share, max)}%` }}
                            title={`Their share ${formatCurrency(m.share)}`}
                          />
                        </div>
                      </div>
                    </div>
                  </th>
                  <td className="num">{formatCurrency(m.paid)}</td>
                  <td className="num">{formatCurrency(m.share)}</td>
                  <td
                    className={`num ${m.balance > 0 ? "amount-positive" : m.balance < 0 ? "amount-negative" : ""}`}
                  >
                    {signed(m.balance)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function Analytics() {
  const { groupId } = useParams<{ groupId: string }>();
  const { user } = useAuth();
  const { data, loading, error, refetch } = useAsync(
    () => fetchAnalyticsPageData(groupId!),
    [groupId],
  );
  useLiveRefresh(refetch, groupId);

  if (loading) return <LoadingState label="Crunching the numbers…" />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;
  if (!data) return null;

  const { group, analytics } = data;
  const { totals } = analytics;

  return (
    <div className="page">
      <Link to={`/groups/${groupId}`} className="back-link">
        ← {group.name}
      </Link>

      <div className="page-header">
        <div>
          <h1>Analytics</h1>
          <p className="muted">
            {totals.firstExpenseDate && totals.lastExpenseDate
              ? `Where ${group.name}'s money went, ${formatDate(totals.firstExpenseDate)} to ${formatDate(totals.lastExpenseDate)}`
              : `Where ${group.name}'s money went`}
          </p>
        </div>
        <div className="page-actions">
          <Link to={`/groups/${groupId}/balances`} className="btn">
            Balances &amp; settle up
          </Link>
        </div>
      </div>

      {totals.expenseCount === 0 ? (
        <EmptyState icon="📊" title="Nothing to analyse yet">
          <p className="muted">Add a few expenses and this page will show where the money went.</p>
          <Link to={`/groups/${groupId}/expenses/new`} className="btn btn-primary">
            + Add expense
          </Link>
        </EmptyState>
      ) : (
        <>
          <section className="stat-row stat-row-compact" aria-label="Summary">
            <div className="stat-card">
              <span className="stat-label">Total spent</span>
              <span className="stat-value">{formatCurrency(totals.totalSpent)}</span>
              <span className="small muted">
                {totals.expenseCount} {totals.expenseCount === 1 ? "expense" : "expenses"}
              </span>
            </div>
            <div className="stat-card">
              <span className="stat-label">Average expense</span>
              <span className="stat-value">{formatCurrency(totals.averageExpense)}</span>
            </div>
            {totals.largestExpense && (
              <div className="stat-card">
                <span className="stat-label">Largest expense</span>
                <span className="stat-value">{formatCurrency(totals.largestExpense.amount)}</span>
                <Link
                  to={`/groups/${groupId}/expenses/${totals.largestExpense.id}`}
                  className="small"
                >
                  {totals.largestExpense.description} · {formatDate(totals.largestExpense.date)}
                </Link>
              </div>
            )}
            <div className="stat-card">
              <span className="stat-label">Settled so far</span>
              <span className="stat-value">{formatCurrency(totals.totalSettled)}</span>
              <span className="small muted">
                {totals.settlementCount} {totals.settlementCount === 1 ? "payment" : "payments"}
              </span>
            </div>
            <div className="stat-card">
              <span className="stat-label">Still outstanding</span>
              <span className="stat-value">
                {totals.outstanding === 0 ? "Nothing" : formatCurrency(totals.outstanding)}
              </span>
              <span className="small muted">
                {totals.outstanding === 0 ? "Everyone's square" : "Waiting to be paid back"}
              </span>
            </div>
          </section>

          <MonthlyChart months={analytics.byMonth} />

          <CategoryBreakdown categories={analytics.byCategory} total={totals.totalSpent} />
          <MemberBreakdown members={analytics.byMember} myId={user?.id} />
        </>
      )}
    </div>
  );
}
