import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useAsync } from "../hooks/useAsync";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { useToast } from "../hooks/useToast";
import { useConfirm } from "../hooks/useConfirm";
import {
  getGroupBalances,
  getSettlementPlan,
  listSettlementHistory,
  recordSettlement,
  deleteSettlement,
} from "../services/balances";
import { getGroup, listMembers } from "../services/groups";
import { listPaymentRules } from "../services/paymentRules";
import { errorMessage } from "../services/api";
import { PaymentRules } from "../components/PaymentRules";
import { WhySettlement } from "../components/WhySettlement";
import { LoadingState } from "../components/LoadingState";
import { ErrorState, InlineError } from "../components/ErrorState";
import { EmptyState } from "../components/EmptyState";
import { Avatar } from "../components/Avatar";
import { SubmitButton } from "../components/SubmitButton";
import { formatCurrency, toMinorUnits, toMajorUnits } from "../utils/currency";
import { formatDate, todayLocalIso } from "../utils/date";
import type { SettlementTransaction } from "../types";

async function fetchSettlementPageData(groupId: string) {
  // The plan is cheap to compute, so load it with everything else
  // instead of hiding it behind an "Optimize" click.
  const [groupRes, balancesRes, historyRes, membersRes, planRes, rulesRes] = await Promise.all([
    getGroup(groupId),
    getGroupBalances(groupId),
    listSettlementHistory(groupId),
    listMembers(groupId),
    getSettlementPlan(groupId),
    listPaymentRules(groupId),
  ]);
  return {
    group: groupRes.group,
    balances: balancesRes.balances,
    history: historyRes.settlements,
    members: membersRes.members,
    plan: planRes.transactions,
    planIsMinimal: planRes.isMinimal,
    planChangedByRules: planRes.changedByRules,
    rules: rulesRes.rules,
  };
}

const txKey = (tx: SettlementTransaction) => `${tx.from}->${tx.to}`;

export function Balances() {
  const { groupId } = useParams<{ groupId: string }>();
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, refetch } = useAsync(
    () => fetchSettlementPageData(groupId!),
    [groupId]
  );

  const [markingKey, setMarkingKey] = useState<string | null>(null);
  const [markAmount, setMarkAmount] = useState("");
  const [markSubmitting, setMarkSubmitting] = useState(false);
  const [markError, setMarkError] = useState<string | null>(null);
  const [undoingId, setUndoingId] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  // Bumping version also reloads the "Why this settlement?" panel.
  useLiveRefresh(() => {
    setVersion((v) => v + 1);
    return refetch();
  }, groupId);

  if (loading) return <LoadingState label="Loading balances…" />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;
  if (!data) return null;

  const { group, balances, history, members, plan, planIsMinimal, planChangedByRules, rules } = data;
  const nameOf = (id: string, fallback?: string | null) =>
    fallback ?? members.find((m) => m.userId === id)?.name ?? "Former member";
  const sorted = [...balances].sort((a, b) => b.balance - a.balance);
  const maxAbs = Math.max(1, ...balances.map((b) => Math.abs(b.balance)));
  const isOwner = members.some((m) => m.userId === user?.id && m.role === "owner");
  const allSettled = balances.every((b) => b.balance === 0);

  async function reload() {
    setVersion((v) => v + 1);
    await refetch();
  }

  function startMarking(tx: SettlementTransaction) {
    setMarkingKey(txKey(tx));
    setMarkAmount(toMajorUnits(tx.amount).toFixed(2));
    setMarkError(null);
  }

  async function confirmMarkPaid(tx: SettlementTransaction) {
    if (!groupId) return;
    const minor = toMinorUnits(parseFloat(markAmount));
    if (!Number.isFinite(minor) || minor <= 0) {
      setMarkError("Enter an amount greater than ₹0");
      return;
    }
    if (minor > tx.amount) {
      setMarkError(`That's more than the ${formatCurrency(tx.amount)} owed. Enter ${formatCurrency(tx.amount)} or less.`);
      return;
    }
    setMarkSubmitting(true);
    setMarkError(null);
    try {
      await recordSettlement(groupId, {
        fromUserId: tx.from,
        toUserId: tx.to,
        amount: minor,
        date: todayLocalIso(),
      });
      setMarkingKey(null);
      toast.success(
        `Recorded: ${nameOf(tx.from, tx.fromName)} paid ${nameOf(tx.to, tx.toName)} ${formatCurrency(minor)}`
      );
      await reload();
    } catch (err) {
      setMarkError(errorMessage(err, "Could not record the payment"));
    } finally {
      setMarkSubmitting(false);
    }
  }

  async function handleUndo(settlementId: string, label: string) {
    if (!groupId) return;
    const ok = await confirm({
      title: "Mark this payment as unpaid?",
      message: `${label}. The balances will go back to how they were before it was recorded.`,
      confirmLabel: "Mark as unpaid",
      danger: true,
    });
    if (!ok) return;
    setUndoingId(settlementId);
    try {
      await deleteSettlement(groupId, settlementId);
      toast.success("Payment removed and balances updated");
      await reload();
    } catch (err) {
      toast.error(errorMessage(err, "Could not undo this payment"));
    } finally {
      setUndoingId(null);
    }
  }

  return (
    <div className="page">
      <Link to={`/groups/${groupId}`} className="back-link">
        ← {group.name}
      </Link>
      <div className="page-header">
        <div>
          <h1>Balances</h1>
          <p className="muted">Who owes what in {group.name}, and how to settle it in as few payments as possible.</p>
        </div>
      </div>

      {allSettled && (
        <div className="settled-banner">
          <span aria-hidden="true">🎉</span> Everyone is settled up. Nothing is owed.
        </div>
      )}

      <div className="grid-2">
        <section className="card">
          <div className="card-header">
            <h2>Net balances</h2>
          </div>
          <ul className="list">
            {sorted.map((b) => {
              const name = nameOf(b.userId, b.name);
              const pct = (Math.abs(b.balance) / maxAbs) * 100;
              return (
                <li key={b.userId} className="list-item">
                  <Avatar name={name} seed={b.userId} />
                  <span className="list-item-main">
                    <span className="list-item-title">
                      {name}
                      {b.userId === user?.id && <span className="muted"> (you)</span>}
                    </span>
                    <span className="list-item-sub">
                      {b.balance === 0 ? "Settled up" : b.balance > 0 ? "Is owed" : "Owes"}
                    </span>
                    {b.balance !== 0 && (
                      <span className="balance-row-bar" aria-hidden="true">
                        <div
                          className={b.balance > 0 ? "bar-positive" : "bar-negative"}
                          style={{ width: `${pct}%` }}
                        />
                      </span>
                    )}
                  </span>
                  <span
                    className={`list-item-end amount ${b.balance > 0 ? "amount-positive" : b.balance < 0 ? "amount-negative" : "muted"}`}
                  >
                    {b.balance === 0 ? "—" : formatCurrency(Math.abs(b.balance))}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <h2>Suggested payments</h2>
              {plan.length > 0 && (
                <p className="small muted">
                  {plan.length === 1 ? "1 payment settles" : `${plan.length} payments settle`} the whole
                  group.{planIsMinimal &&
                    (planChangedByRules
                      ? " That's the fewest possible with your group's payment rules."
                      : " That's the fewest possible.")}
                </p>
              )}
            </div>
          </div>
          {plan.length === 0 ? (
            <p className="muted">Nothing to settle. Everyone's even.</p>
          ) : (
            <ul className="list">
              {plan.map((tx) => {
                const key = txKey(tx);
                const isMarking = markingKey === key;
                const from = nameOf(tx.from, tx.fromName);
                const to = nameOf(tx.to, tx.toName);
                return (
                  <li key={key} className="list-item" style={{ flexWrap: "wrap" }}>
                    <span className="list-item-main">
                      <span className="transfer">
                        <Avatar name={from} seed={tx.from} size="sm" />
                        <strong>{from}</strong>
                        <span className="transfer-arrow">→</span>
                        <strong>{to}</strong>
                      </span>
                      <span className="amount" style={{ marginTop: "0.2rem" }}>
                        {formatCurrency(tx.amount)}
                      </span>
                      {tx.breaksRule && (
                        <span className="small muted">
                          <span className="badge badge-danger">Against a rule</span> There's no way to
                          settle up without this payment.
                        </span>
                      )}
                    </span>
                    <span className="list-item-end">
                      {!isMarking && (
                        <button type="button" className="btn-sm" onClick={() => startMarking(tx)}>
                          Mark as paid
                        </button>
                      )}
                    </span>
                    {isMarking && (
                      <form
                        className="mark-paid-form"
                        style={{ width: "100%" }}
                        onSubmit={(e) => {
                          e.preventDefault();
                          void confirmMarkPaid(tx);
                        }}
                      >
                        <span className="input-prefix">
                          <span>₹</span>
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0.01"
                            value={markAmount}
                            onChange={(e) => setMarkAmount(e.target.value)}
                            aria-label="Amount paid"
                            autoFocus
                          />
                        </span>
                        <SubmitButton busy={markSubmitting} busyLabel="Saving…" className="btn-primary btn-sm">
                          Confirm
                        </SubmitButton>
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() => {
                            setMarkingKey(null);
                            setMarkError(null);
                          }}
                        >
                          Cancel
                        </button>
                        <span className="small muted">Paid less? Enter the actual amount.</span>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {markError && (
            <div style={{ marginTop: "0.75rem" }}>
              <InlineError message={markError} onDismiss={() => setMarkError(null)} />
            </div>
          )}
        </section>
      </div>

      {groupId && <WhySettlement groupId={groupId} version={version} />}

      {groupId && user && (
        <PaymentRules
          groupId={groupId}
          rules={rules}
          members={members}
          myId={user.id}
          isOwner={isOwner}
          onChange={reload}
        />
      )}

      <section className="card">
        <div className="card-header">
          <h2>Payment history</h2>
        </div>
        {history.length === 0 ? (
          <EmptyState icon="🕓" title="No payments recorded yet">
            <p className="small">Use "Mark as paid" above when someone settles up.</p>
          </EmptyState>
        ) : (
          <ul className="list">
            {history.map((s) => {
              const from = nameOf(s.fromUserId, s.fromName);
              const to = nameOf(s.toUserId, s.toName);
              const label = `${from} paid ${to} ${formatCurrency(s.amount)}`;
              return (
                <li key={s.id} className="list-item">
                  <span className="badge badge-success" aria-hidden="true">
                    ✓
                  </span>
                  <span className="list-item-main">
                    <span className="list-item-title">{label}</span>
                    <span className="list-item-sub">
                      {formatDate(s.date)}
                      {s.note && ` · ${s.note}`}
                    </span>
                  </span>
                  {(s.recordedBy === user?.id || isOwner) && (
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() => handleUndo(s.id, label)}
                      disabled={undoingId === s.id}
                    >
                      {undoingId === s.id ? "Undoing…" : "Undo"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
