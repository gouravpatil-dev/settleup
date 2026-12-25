import { useEffect, useState } from "react";
import { getSettlementExplanation } from "../services/balances";
import { errorMessage } from "../services/api";
import { InlineError } from "./ErrorState";
import { formatCurrency } from "../utils/currency";
import type { SettlementExplanation } from "../types";

function PlanReason({ data }: { data: SettlementExplanation }) {
  return (
    <div className="small muted" style={{ margin: "0.25rem 0 0.75rem" }}>
      {data.changedByRules ? (
        <p>
          The group's payment rules changed this plan. Without them it would take{" "}
          {data.unrestrictedTransactionCount}{" "}
          {data.unrestrictedTransactionCount === 1 ? "payment" : "payments"}.
        </p>
      ) : data.method === "exact" ? (
        <>
          <p>
            The group splits into smaller sets of people whose debts cancel out among themselves.
            Settling each set separately takes {data.optimizedTransactionCount} payments. Always
            pairing the biggest debt with the biggest credit would take {data.greedyTransactionCount}.
          </p>
          <ul aria-label="Who settles together">
            {data.groups.map((people) => (
              <li key={people[0].userId}>{people.map((p) => p.name ?? "Former member").join(", ")}</li>
            ))}
          </ul>
        </>
      ) : (
        <p>
          Each step pairs whoever owes the most with whoever is owed the most, and pays as much as
          possible between them.
        </p>
      )}
      {data.steps.length > 0 && (
        <p>
          {data.isMinimal
            ? `No other plan can settle this group in fewer payments${data.changedByRules ? " and follow the rules" : ""}.`
            : data.steps.some((s) => s.breaksRule)
              ? "Some payments go against a rule, because the debts can't be settled without them. They're kept as small as possible."
              : "This group is too large to check every combination, so a plan with fewer payments might exist."}
        </p>
      )}
    </div>
  );
}

/**
 * Collapsible "Why this settlement?" panel. `version` should change
 * whenever the group's balances change (e.g. after recording a payment)
 * so a previously opened explanation doesn't go stale.
 */
export function WhySettlement({ groupId, version = 0 }: { groupId: string; version?: number }) {
  const [open, setOpen] = useState(false);
  // Results are tagged with the (group, version) they were fetched for,
  // so a change in balances makes the cached explanation stale without
  // having to reset state from an effect.
  const key = `${groupId}:${version}`;
  const [result, setResult] = useState<{
    key: string;
    data?: SettlementExplanation;
    error?: string;
  } | null>(null);
  const resultKey = result?.key;

  useEffect(() => {
    if (!open || resultKey === key) return;
    let cancelled = false;
    getSettlementExplanation(groupId)
      .then((data) => {
        if (!cancelled) setResult({ key, data });
      })
      .catch((err) => {
        if (!cancelled) setResult({ key, error: errorMessage(err, "Could not load the explanation") });
      });
    return () => {
      cancelled = true;
    };
  }, [open, key, resultKey, groupId]);

  const current = result?.key === key ? result : null;
  const loading = open && !current;
  const data = current?.data ?? null;
  const error = current?.error ?? null;

  return (
    <section className="card">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="why-settlement-toggle"
        aria-expanded={open}
      >
        <span>💡 Why this settlement?</span>
        <span className="muted" aria-hidden="true">
          {open ? "▾" : "▸"}
        </span>
      </button>

      {open && (
        <div className="why-settlement-body">
          {loading && <p className="muted">Working it out…</p>}
          {error && <InlineError message={error} />}

          {data && (
            <>
              <div className="before-after">
                <div className="stat-card">
                  <span className="stat-label">Before</span>
                  <span className="stat-value">{data.rawObligationCount}</span>
                  <span className="small muted">
                    individual {data.rawObligationCount === 1 ? "debt" : "debts"} from expenses
                  </span>
                </div>
                <span className="arrow" aria-hidden="true">
                  →
                </span>
                <div className="stat-card">
                  <span className="stat-label">After</span>
                  <span className="stat-value amount-positive">{data.optimizedTransactionCount}</span>
                  <span className="small muted">
                    {data.optimizedTransactionCount === 1 ? "payment" : "payments"} to settle everyone
                  </span>
                </div>
              </div>

              <div className="two-col">
                <div>
                  <h3>Owed money</h3>
                  {data.creditors.length === 0 ? (
                    <p className="small muted">Nobody</p>
                  ) : (
                    <ul>
                      {data.creditors.map((c) => (
                        <li key={c.userId}>
                          {c.name} <span className="amount amount-positive">{formatCurrency(c.balance)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h3>Owe money</h3>
                  {data.debtors.length === 0 ? (
                    <p className="small muted">Nobody</p>
                  ) : (
                    <ul>
                      {data.debtors.map((d) => (
                        <li key={d.userId}>
                          {d.name}{" "}
                          <span className="amount amount-negative">{formatCurrency(Math.abs(d.balance))}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div>
                <h3>How the payments were chosen</h3>
                <PlanReason data={data} />
                {data.steps.length === 0 ? (
                  <p className="small muted">Nothing to match. Everyone's already settled.</p>
                ) : (
                  <ol className="steps">
                    {data.steps.map((step) => (
                      <li key={step.step}>
                        <strong>{step.fromName}</strong> pays <strong>{step.toName}</strong>{" "}
                        <span className="amount">{formatCurrency(step.amount)}</span>
                        {step.breaksRule && <span className="badge badge-danger">Against a rule</span>}
                        <div className="step-detail">
                          {step.toName}: owed {formatCurrency(step.creditorRemainingBefore)} →{" "}
                          {formatCurrency(step.creditorRemainingAfter)} · {step.fromName}: owes{" "}
                          {formatCurrency(step.debtorRemainingBefore)} →{" "}
                          {formatCurrency(step.debtorRemainingAfter)}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
