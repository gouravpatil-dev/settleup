import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useAsync } from "../hooks/useAsync";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { useToast } from "../hooks/useToast";
import { useConfirm } from "../hooks/useConfirm";
import { getGroup, listMembers, addMember, removeMember, deleteGroup } from "../services/groups";
import { listExpenses } from "../services/expenses";
import { downloadGroupCsv, type ExportKind } from "../services/exports";
import { getGroupBalances } from "../services/balances";
import { errorMessage } from "../services/api";
import { LoadingState } from "../components/LoadingState";
import { ErrorState, InlineError } from "../components/ErrorState";
import { EmptyState } from "../components/EmptyState";
import { InviteLink } from "../components/InviteLink";
import { ExpenseRow } from "../components/ExpenseRow";
import { GroupTitle } from "../components/GroupTitle";
import { Avatar } from "../components/Avatar";
import { SubmitButton } from "../components/SubmitButton";
import { formatCurrency } from "../utils/currency";

const RECENT_COUNT = 8;

async function fetchGroupDetails(groupId: string) {
  const [groupRes, membersRes, expensesRes, balancesRes] = await Promise.all([
    getGroup(groupId),
    listMembers(groupId),
    listExpenses(groupId),
    getGroupBalances(groupId),
  ]);
  return {
    group: groupRes.group,
    members: membersRes.members,
    expenses: expensesRes.expenses,
    balances: balancesRes.balances,
  };
}

export function GroupDetails() {
  const { groupId } = useParams<{ groupId: string }>();
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const { data, loading, error, refetch } = useAsync(() => fetchGroupDetails(groupId!), [groupId]);
  useLiveRefresh(refetch, groupId);

  const [memberEmail, setMemberEmail] = useState("");
  const [addingMember, setAddingMember] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [inviteVersion, setInviteVersion] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [exporting, setExporting] = useState<ExportKind | null>(null);

  if (loading) return <LoadingState label="Loading group…" />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;
  if (!data) return null;

  const { group, members, expenses, balances } = data;
  const isOwner = members.some((m) => m.userId === user?.id && m.role === "owner");
  const totalSpending = expenses.reduce((sum, e) => sum + e.amount, 0);
  const recentExpenses = expenses.slice(0, RECENT_COUNT);
  const balanceByUser = new Map(balances.map((b) => [b.userId, b.balance]));
  const nameByUser = new Map(members.map((m) => [m.userId, m.name]));
  const myBalance = balanceByUser.get(user?.id ?? "") ?? 0;
  const unsettledCount = balances.filter((b) => b.balance !== 0).length;

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    const email = memberEmail.trim();
    if (!email || !groupId) return;
    setAddingMember(true);
    setMemberError(null);
    try {
      const { member } = await addMember(groupId, email);
      setMemberEmail("");
      toast.success(`${member.name} added to ${group.name}`);
      await refetch();
    } catch (err) {
      setMemberError(errorMessage(err, "Could not add member"));
    } finally {
      setAddingMember(false);
    }
  }

  async function handleRemoveMember(userId: string, name: string) {
    if (!groupId) return;
    const ok = await confirm({
      title: `Remove ${name}?`,
      message: "They'll lose access to this group. Members with an unsettled balance can't be removed until they settle up. The group's invite link will stop working, so they can't use it to come back.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    setBusyMemberId(userId);
    setMemberError(null);
    try {
      await removeMember(groupId, userId);
      toast.success(`${name} removed`);
      setInviteVersion((v) => v + 1); // the server turned the link off
      await refetch();
    } catch (err) {
      setMemberError(errorMessage(err, "Could not remove member"));
    } finally {
      setBusyMemberId(null);
    }
  }

  async function handleExport(kind: ExportKind) {
    if (!groupId) return;
    setExporting(kind);
    try {
      const filename = await downloadGroupCsv(groupId, kind);
      toast.success(`Downloaded ${filename}`);
    } catch (err) {
      toast.error(errorMessage(err, "Could not export the CSV"));
    } finally {
      setExporting(null);
    }
  }

  async function handleLeave() {
    if (!groupId || !user) return;
    const ok = await confirm({
      title: `Leave "${group.name}"?`,
      message: "You'll lose access to this group. Expenses you're part of stay in it. To come back, you'll need the owner to add you or send you an invite link.",
      confirmLabel: "Leave group",
      danger: true,
    });
    if (!ok) return;
    setLeaving(true);
    try {
      await removeMember(groupId, user.id);
      toast.success(`You left "${group.name}"`);
      navigate("/groups", { replace: true });
    } catch (err) {
      toast.error(errorMessage(err, "Could not leave the group"));
      setLeaving(false);
    }
  }

  async function handleDeleteGroup() {
    if (!groupId) return;
    const ok = await confirm({
      title: `Delete "${group.name}"?`,
      message: "All of its expenses and settlement history will be deleted for everyone. This can't be undone.",
      confirmLabel: "Delete group",
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteGroup(groupId);
      toast.success(`Deleted "${group.name}"`);
      navigate("/groups", { replace: true });
    } catch (err) {
      toast.error(errorMessage(err, "Could not delete the group"));
    }
  }

  return (
    <div className="page">
      <Link to="/groups" className="back-link">
        ← All groups
      </Link>

      <div className="page-header">
        <div>
          <GroupTitle group={group} canRename={isOwner} onRenamed={refetch} />
          <p className="muted">
            {members.length} {members.length === 1 ? "member" : "members"} · {expenses.length}{" "}
            {expenses.length === 1 ? "expense" : "expenses"}
          </p>
        </div>
        <div className="page-actions">
          <Link to={`/groups/${groupId}/analytics`} className="btn">
            Analytics
          </Link>
          <Link to={`/groups/${groupId}/activity`} className="btn">
            Activity
          </Link>
          <Link to={`/groups/${groupId}/recurring`} className="btn">
            Recurring
          </Link>
          <Link to={`/groups/${groupId}/balances`} className="btn">
            Balances &amp; settle up
          </Link>
          <Link to={`/groups/${groupId}/expenses/new`} className="btn btn-primary">
            + Add expense
          </Link>
        </div>
      </div>

      <section className="stat-row">
        <div className="stat-card">
          <span className="stat-label">Total spending</span>
          <span className="stat-value">{formatCurrency(totalSpending)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Your balance</span>
          <span
            className={`stat-value ${myBalance > 0 ? "amount-positive" : myBalance < 0 ? "amount-negative" : ""}`}
          >
            {myBalance === 0
              ? "Settled"
              : myBalance > 0
                ? `+${formatCurrency(myBalance)}`
                : `−${formatCurrency(-myBalance)}`}
          </span>
          <span className="small muted">
            {myBalance === 0 ? "You're all square" : myBalance > 0 ? "You're owed" : "You owe"}
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Status</span>
          <span className="stat-value">
            {unsettledCount === 0 ? "All settled" : `${unsettledCount} unsettled`}
          </span>
          <Link to={`/groups/${groupId}/balances`} className="small">
            View balances →
          </Link>
        </div>
      </section>

      <div className="grid-2">
        <section className="card">
          <div className="card-header">
            <h2>Recent expenses</h2>
            {expenses.length > 0 && (
              <Link to={`/groups/${groupId}/expenses`} className="small">
                {expenses.length > RECENT_COUNT ? `View all ${expenses.length}` : "Search"} →
              </Link>
            )}
          </div>
          {recentExpenses.length === 0 ? (
            <EmptyState icon="🧾" title="No expenses yet">
              <Link to={`/groups/${groupId}/expenses/new`} className="btn btn-primary btn-sm">
                Add the first one
              </Link>
            </EmptyState>
          ) : (
            <ul className="list">
              {recentExpenses.map((expense) => (
                <ExpenseRow key={expense.id} expense={expense} payer={nameByUser.get(expense.paidBy)} />
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <div className="card-header">
            <h2>Members</h2>
          </div>
          <ul className="list">
            {members.map((member) => {
              const balance = balanceByUser.get(member.userId) ?? 0;
              return (
                <li key={member.id} className="list-item">
                  <Avatar name={member.name} seed={member.userId} />
                  <span className="list-item-main">
                    <span className="list-item-title">
                      {member.name}
                      {member.userId === user?.id && <span className="muted"> (you)</span>}
                    </span>
                    <span className="list-item-sub">{member.email}</span>
                  </span>
                  <span className="list-item-end">
                    {member.role === "owner" && <span className="badge badge-primary">Owner</span>}
                    {balance !== 0 && (
                      <span className={`small amount ${balance > 0 ? "amount-positive" : "amount-negative"}`}>
                        {balance > 0 ? "+" : "−"}
                        {formatCurrency(Math.abs(balance))}
                      </span>
                    )}
                    {isOwner && member.role !== "owner" && (
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        onClick={() => handleRemoveMember(member.userId, member.name)}
                        disabled={busyMemberId === member.userId}
                        aria-label={`Remove ${member.name}`}
                      >
                        {busyMemberId === member.userId ? "Removing…" : "Remove"}
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>

          {isOwner && (
            <form className="form" onSubmit={handleAddMember} style={{ marginTop: "1rem" }}>
              <label className="field" htmlFor="member-email">
                Add someone by email
                <span className="field-hint">They need a SettleUp account first. If they don't have one, send the invite link.</span>
              </label>
              <div className="inline-form">
                <input
                  id="member-email"
                  type="email"
                  placeholder="friend@example.com"
                  value={memberEmail}
                  onChange={(e) => setMemberEmail(e.target.value)}
                />
                <SubmitButton busy={addingMember} busyLabel="Adding…" disabled={!memberEmail.trim()}>
                  Add
                </SubmitButton>
              </div>
            </form>
          )}
          {isOwner && <InviteLink key={inviteVersion} groupId={group.id} />}
          {memberError && (
            <div style={{ marginTop: "0.75rem" }}>
              <InlineError message={memberError} onDismiss={() => setMemberError(null)} />
            </div>
          )}
        </section>
      </div>

      <section className="card">
        <div className="card-header">
          <div>
            <h2>Export</h2>
            <p className="small muted">
              Download everything as CSV for Excel or Google Sheets: every expense with each
              person's share, and every recorded payment.
            </p>
          </div>
          <div className="page-actions">
            <button
              type="button"
              className="btn-sm"
              onClick={() => handleExport("expenses")}
              disabled={exporting !== null}
            >
              {exporting === "expenses" ? "Preparing…" : "Expenses CSV"}
            </button>
            <button
              type="button"
              className="btn-sm"
              onClick={() => handleExport("settlements")}
              disabled={exporting !== null}
            >
              {exporting === "settlements" ? "Preparing…" : "Payments CSV"}
            </button>
          </div>
        </div>
      </section>

      {!isOwner && (
        <section className="card">
          <div className="card-header">
            <div>
              <h2>Leave this group</h2>
              <p className="small muted">
                {myBalance === 0 ? (
                  "You're settled up, so you can leave whenever you like."
                ) : (
                  <>
                    You can leave once your balance is settled.{" "}
                    <Link to={`/groups/${groupId}/balances`}>Settle up</Link>
                  </>
                )}
              </p>
            </div>
            <button
              type="button"
              className="danger"
              onClick={handleLeave}
              disabled={leaving || myBalance !== 0}
            >
              {leaving ? "Leaving…" : "Leave group"}
            </button>
          </div>
        </section>
      )}

      {isOwner && (
        <section className="card">
          <div className="card-header">
            <div>
              <h2>Danger zone</h2>
              <p className="small muted">Deleting a group removes it for every member.</p>
            </div>
            <button type="button" className="danger" onClick={handleDeleteGroup}>
              Delete group
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
