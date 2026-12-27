import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAsync } from "../hooks/useAsync";
import { useAuth } from "../hooks/useAuth";
import { useLastLoaded } from "../hooks/useLastLoaded";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { getExpense } from "../services/expenses";
import { listMembers } from "../services/groups";
import { ExpenseForm } from "../components/ExpenseForm";
import { LoadingState } from "../components/LoadingState";
import { ErrorState, InlineError } from "../components/ErrorState";
import { canChangeExpense } from "../utils/permissions";
import type { Expense } from "../types";

async function fetchForEdit(groupId: string, expenseId: string) {
  const [{ expense }, { members }] = await Promise.all([
    getExpense(groupId, expenseId),
    listMembers(groupId),
  ]);
  return { expense, members };
}

/** The parts the form can change, to tell a real edit from, say, a new receipt. */
function editableParts(e: Expense): string {
  return JSON.stringify([
    e.description, e.amount, e.currency, e.paidBy, e.splitType, e.date, e.category, e.notes, e.participants,
  ]);
}

export function EditExpense() {
  const { groupId, expenseId } = useParams<{ groupId: string; expenseId: string }>();
  const { user } = useAuth();
  const { data, error, refetch } = useAsync(
    () => fetchForEdit(groupId!, expenseId!),
    [groupId, expenseId]
  );
  useLiveRefresh(refetch, groupId);
  const loaded = useLastLoaded(data);
  // The version the form was filled from. Live updates don't overwrite
  // what's being typed; the user decides whether to load the newer one.
  const [base, setBase] = useState<Expense | null>(null);
  if (loaded && !base) setBase(loaded.expense);

  const backLink = (
    <Link to={`/groups/${groupId}/expenses/${expenseId}`} className="back-link">
      ← Back to expense
    </Link>
  );

  if (!loaded || !base) {
    if (!error) return <LoadingState label="Loading expense…" />;
    return (
      <div className="page" style={{ maxWidth: 640 }}>
        {backLink}
        <ErrorState message={error} onRetry={refetch} />
      </div>
    );
  }

  if (!canChangeExpense(loaded.expense, loaded.members, user?.id)) {
    return (
      <div className="page" style={{ maxWidth: 640 }}>
        {backLink}
        <ErrorState message="Only the person who added this expense, the person who paid, or the group owner can edit it." />
      </div>
    );
  }

  const changedMeanwhile = editableParts(loaded.expense) !== editableParts(base);

  return (
    <div className="page" style={{ maxWidth: 640 }}>
      {backLink}
      <div>
        <h1>Edit expense</h1>
        <p className="muted">
          Saving updates everyone's balances.
          {base.recurringId && " Only this one changes, not the schedule or its other expenses."}
        </p>
      </div>

      {error && <InlineError message={`Couldn't refresh this expense: ${error}`} />}
      {changedMeanwhile && (
        <div className="alert" role="alert">
          <span className="alert-icon" aria-hidden="true">
            !
          </span>
          <span className="alert-body">
            This expense was changed while you were editing. Saving will replace those changes.
          </span>
          <button type="button" className="btn-sm" onClick={() => setBase(loaded.expense)}>
            Load latest version
          </button>
        </div>
      )}

      {/* The key starts the form afresh when a newer version is loaded. */}
      <ExpenseForm
        key={editableParts(base)}
        groupId={groupId!}
        members={loaded.members}
        expense={base}
      />
    </div>
  );
}
