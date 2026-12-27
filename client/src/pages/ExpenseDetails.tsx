import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAsync } from "../hooks/useAsync";
import { useAuth } from "../hooks/useAuth";
import { ReceiptPanel } from "../components/ReceiptPanel";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { useConfirm } from "../hooks/useConfirm";
import { useToast } from "../hooks/useToast";
import { deleteExpense, getExpense } from "../services/expenses";
import { errorMessage } from "../services/api";
import { listMembers } from "../services/groups";
import { LoadingState } from "../components/LoadingState";
import { ErrorState, InlineError } from "../components/ErrorState";
import { Avatar } from "../components/Avatar";
import { formatCurrency } from "../utils/currency";
import { formatDate } from "../utils/date";
import { canChangeExpense } from "../utils/permissions";

async function fetchExpenseDetails(groupId: string, expenseId: string) {
  const [expenseRes, membersRes] = await Promise.all([
    getExpense(groupId, expenseId),
    listMembers(groupId),
  ]);
  return { expense: expenseRes.expense, members: membersRes.members };
}

const SPLIT_LABEL = {
  equal: "Split equally",
  exact: "Split by exact amounts",
  percentage: "Split by percentage",
  shares: "Split by shares",
} as const;

export function ExpenseDetails() {
  const { groupId, expenseId } = useParams<{ groupId: string; expenseId: string }>();
  const { data, loading, error, refetch } = useAsync(
    () => fetchExpenseDetails(groupId!, expenseId!),
    [groupId, expenseId]
  );
  useLiveRefresh(refetch, groupId);
  const { user } = useAuth();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  if (loading) return <LoadingState label="Loading expense…" />;
  if (error) {
    // Also where you land if someone deletes the expense while you're looking at it.
    return (
      <div className="page" style={{ maxWidth: 720 }}>
        <Link to={`/groups/${groupId}`} className="back-link">
          ← Back to group
        </Link>
        <ErrorState message={error} onRetry={refetch} />
      </div>
    );
  }
  if (!data) return null;

  const { expense, members } = data;
  const nameByUserId = new Map(members.map((m) => [m.userId, m.name]));
  const payer = nameByUserId.get(expense.paidBy) ?? "Former member";
  const isOwner = members.some((m) => m.userId === user?.id && m.role === "owner");
  const canManageReceipt =
    !expense.receipt || expense.receipt.uploadedBy === user?.id || isOwner;

  async function handleDelete() {
    const ok = await confirm({
      title: `Delete "${expense.description}"?`,
      message:
        `This removes the ${formatCurrency(expense.amount)} expense` +
        `${expense.receipt ? " and its receipt" : ""} for everyone and updates balances. ` +
        "Payments already recorded stay. This can't be undone.",
      confirmLabel: "Delete expense",
      danger: true,
    });
    if (!ok) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteExpense(groupId!, expense.id);
      toast.success(`Deleted "${expense.description}"`);
      navigate(`/groups/${groupId}`, { replace: true });
    } catch (err) {
      setDeleteError(errorMessage(err, "Could not delete the expense"));
      setDeleting(false);
    }
  }

  return (
    <div className="page" style={{ maxWidth: 720 }}>
      <Link to={`/groups/${groupId}`} className="back-link">
        ← Back to group
      </Link>

      <div className="page-header">
        <div>
          <h1>{expense.description}</h1>
          <p className="muted">
            {formatDate(expense.date)}
            {expense.category && (
              <>
                {" · "}
                <span className="badge">{expense.category}</span>
              </>
            )}
            {expense.recurringId && (
              <>
                {" · "}
                <Link to={`/groups/${groupId}/recurring`} className="badge badge-primary">
                  🔁 Repeats
                </Link>
              </>
            )}
          </p>
        </div>
        {canChangeExpense(expense, members, user?.id) && (
          <div className="page-actions">
            <Link to={`/groups/${groupId}/expenses/${expense.id}/edit`} className="btn btn-sm">
              Edit
            </Link>
            <button
              type="button"
              className="btn-danger btn-sm"
              onClick={handleDelete}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete"}
            </button>
          </div>
        )}
      </div>

      {deleteError && <InlineError message={deleteError} onDismiss={() => setDeleteError(null)} />}

      <section className="stat-row">
        <div className="stat-card">
          <span className="stat-label">Amount</span>
          <span className="stat-value">{formatCurrency(expense.amount)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Paid by</span>
          <span className="stat-value" style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Avatar name={payer} seed={expense.paidBy} size="sm" />
            {payer}
          </span>
        </div>
      </section>

      <ReceiptPanel
        groupId={groupId!}
        expense={expense}
        canManage={canManageReceipt}
        uploaderName={
          expense.receipt ? (nameByUserId.get(expense.receipt.uploadedBy) ?? "a former member") : null
        }
        onChanged={refetch}
      />

      {expense.notes && (
        <section className="card">
          <h2>Notes</h2>
          <p className="muted" style={{ marginTop: "0.4rem" }}>
            {expense.notes}
          </p>
        </section>
      )}

      <section className="card">
        <div className="card-header">
          <h2>{SPLIT_LABEL[expense.splitType]}</h2>
          <span className="small muted">
            {expense.participants.length} {expense.participants.length === 1 ? "person" : "people"}
          </span>
        </div>
        <ul className="list">
          {expense.participants.map((p) => {
            const name = nameByUserId.get(p.userId) ?? "Former member";
            const isPayer = p.userId === expense.paidBy;
            return (
              <li key={p.userId} className="list-item">
                <Avatar name={name} seed={p.userId} />
                <span className="list-item-main">
                  <span className="list-item-title">{name}</span>
                  <span className="list-item-sub">
                    {isPayer ? "Paid, and covers their own share" : `Owes ${payer}`}
                    {p.percentage !== null && ` · ${p.percentage}%`}
                    {p.shares !== null && ` · ${p.shares} share${p.shares === 1 ? "" : "s"}`}
                  </span>
                </span>
                <span className="list-item-end amount">{formatCurrency(p.amount)}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
