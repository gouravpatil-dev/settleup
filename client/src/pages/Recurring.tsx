import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useAsync } from "../hooks/useAsync";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { useToast } from "../hooks/useToast";
import { useConfirm } from "../hooks/useConfirm";
import { getGroup, listMembers } from "../services/groups";
import { deleteRecurring, listRecurring, setRecurringActive } from "../services/recurring";
import { errorMessage } from "../services/api";
import { LoadingState } from "../components/LoadingState";
import { ErrorState, InlineError } from "../components/ErrorState";
import { EmptyState } from "../components/EmptyState";
import { Avatar } from "../components/Avatar";
import { formatCurrency } from "../utils/currency";
import { formatDate } from "../utils/date";
import { describeFrequency } from "../utils/recurring";
import type { RecurringExpense } from "../types";

async function fetchRecurringPage(groupId: string) {
  const [groupRes, membersRes, recurringRes] = await Promise.all([
    getGroup(groupId),
    listMembers(groupId),
    listRecurring(groupId),
  ]);
  return { group: groupRes.group, members: membersRes.members, recurring: recurringRes.recurring };
}

function statusOf(r: RecurringExpense): { label: string; className: string } {
  if (r.nextDate === null) return { label: "Finished", className: "badge" };
  if (!r.active) return { label: "Paused", className: "badge badge-danger" };
  return { label: "Active", className: "badge badge-success" };
}

/** Phase 12: a group's recurring expenses (rent, subscriptions…). */
export function Recurring() {
  const { groupId } = useParams<{ groupId: string }>();
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, refetch } = useAsync(() => fetchRecurringPage(groupId!), [groupId]);
  useLiveRefresh(refetch, groupId);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  if (loading) return <LoadingState label="Loading recurring expenses…" />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;
  if (!data) return null;

  const { group, members, recurring } = data;
  const nameByUser = new Map(members.map((m) => [m.userId, m.name]));
  const isOwner = members.some((m) => m.userId === user?.id && m.role === "owner");

  async function toggle(r: RecurringExpense) {
    setBusyId(r.id);
    setActionError(null);
    try {
      const res = await setRecurringActive(groupId!, r.id, !r.active);
      if (res.recurring.active) {
        toast.success(
          `Resumed "${r.description}"` +
            (res.recurring.nextDate ? `; next on ${formatDate(res.recurring.nextDate)}` : "")
        );
      } else {
        toast.success(`Paused "${r.description}"`);
      }
      await refetch();
    } catch (err) {
      setActionError(errorMessage(err, "Could not update the recurring expense"));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(r: RecurringExpense) {
    const ok = await confirm({
      title: `Stop "${r.description}"?`,
      message:
        "No more expenses will be added from this schedule. The ones it already added stay in the group.",
      confirmLabel: "Stop repeating",
      danger: true,
    });
    if (!ok) return;
    setBusyId(r.id);
    setActionError(null);
    try {
      await deleteRecurring(groupId!, r.id);
      toast.success(`Stopped "${r.description}"`);
      await refetch();
    } catch (err) {
      setActionError(errorMessage(err, "Could not stop the recurring expense"));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="page">
      <Link to={`/groups/${groupId}`} className="back-link">
        ← Back to {group.name}
      </Link>

      <div className="page-header">
        <div>
          <h1>Recurring expenses</h1>
          <p className="muted">
            Rent, subscriptions and other regular bills, added to {group.name} automatically on each date.
          </p>
        </div>
        <div className="page-actions">
          <Link to={`/groups/${groupId}/expenses/new?repeat=monthly`} className="btn btn-primary">
            + New recurring expense
          </Link>
        </div>
      </div>

      {actionError && <InlineError message={actionError} onDismiss={() => setActionError(null)} />}

      <section className="card">
        {recurring.length === 0 ? (
          <EmptyState icon="🔁" title="Nothing repeats yet">
            <p className="small muted">
              When you add an expense, pick how often it repeats. It'll be added on each date for you.
            </p>
            <Link to={`/groups/${groupId}/expenses/new?repeat=monthly`} className="btn btn-primary btn-sm">
              Set one up
            </Link>
          </EmptyState>
        ) : (
          <ul className="list">
            {recurring.map((r) => {
              const payer = nameByUser.get(r.paidBy) ?? "Former member";
              const status = statusOf(r);
              const canManage = r.createdBy === user?.id || isOwner;
              const finished = r.nextDate === null;
              return (
                <li key={r.id} className="list-item recurring-item">
                  <Avatar name={payer} seed={r.paidBy} />
                  <span className="list-item-main">
                    <span className="list-item-title">
                      {r.description} <span className={status.className}>{status.label}</span>
                    </span>
                    <span className="list-item-sub">
                      {describeFrequency(r.frequency, r.interval)} · {payer} pays ·{" "}
                      {r.participants.length} {r.participants.length === 1 ? "person" : "people"}
                    </span>
                    <span className="list-item-sub">
                      {finished
                        ? `Ended${r.endDate ? ` ${formatDate(r.endDate)}` : ""}`
                        : r.active
                          ? `Next: ${formatDate(r.nextDate!)}`
                          : "Paused, nothing will be added"}
                      {r.endDate && !finished && ` · ends ${formatDate(r.endDate)}`}
                      {` · added ${r.occurrencesGenerated} so far`}
                    </span>
                    {r.pausedReason && <span className="list-item-sub validation-error">{r.pausedReason}</span>}
                  </span>
                  <span className="list-item-end">
                    <span className="amount">{formatCurrency(r.amount)}</span>
                    {canManage && !finished && (
                      <button
                        type="button"
                        className="btn-sm"
                        disabled={busyId === r.id}
                        onClick={() => toggle(r)}
                        aria-label={`${r.active ? "Pause" : "Resume"} ${r.description}`}
                      >
                        {r.active ? "Pause" : "Resume"}
                      </button>
                    )}
                    {canManage && (
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        disabled={busyId === r.id}
                        onClick={() => remove(r)}
                        aria-label={`Stop ${r.description}`}
                      >
                        {finished ? "Remove" : "Stop"}
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
