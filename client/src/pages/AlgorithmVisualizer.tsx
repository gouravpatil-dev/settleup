import { useState, type CSSProperties } from "react";
import { optimizeSampleBalances } from "../services/algorithm";
import { errorMessage } from "../services/api";
import { InlineError } from "../components/ErrorState";
import { Avatar } from "../components/Avatar";
import { SpeedComparison } from "../components/SpeedComparison";
import { SubmitButton } from "../components/SubmitButton";
import type { AlgorithmDemoResult } from "../types";

interface Row {
  key: number;
  name: string;
  balance: string; // kept as typed while editing
}

// The spec's worked example: A +500, B +100, C −300, D −300.
const EXAMPLES: Array<{ label: string; rows: Array<[string, number]> }> = [
  { label: "Spec example", rows: [["A", 500], ["B", 100], ["C", -300], ["D", -300]] },
  { label: "Goa trip", rows: [["Asha", 2400], ["Ravi", -800], ["Meera", -900], ["Kabir", -700]] },
  {
    label: "Flatmates",
    rows: [["Neel", 1500], ["Isha", 600], ["Dev", -300], ["Tara", -900], ["Om", -900]],
  },
  {
    // Two sets that cancel out: 600 = 300 + 300 and 500 = 400 + 100.
    label: "Greedy falls short",
    rows: [["Asha", 600], ["Ravi", 500], ["Meera", -400], ["Kabir", -300], ["Tara", -300], ["Om", -100]],
  },
];

let nextKey = 1;
function toRows(rows: Array<[string, number]>): Row[] {
  return rows.map(([name, balance]) => ({ key: nextKey++, name, balance: String(balance) }));
}

const WHOLE_NUMBER = /^-?\d+$/;

/**
 * Formats a whole-rupee demo balance. The demo works in whole rupees
 * (not paise like the rest of the app) because it's about the shape of
 * the algorithm, not currency precision, and whole numbers are easier
 * to follow step by step.
 */
function rupees(n: number): string {
  return `₹${Math.abs(n).toLocaleString("en-IN")}`;
}

function TransactionList({
  label,
  transactions,
}: {
  label: string;
  transactions: AlgorithmDemoResult["transactions"];
}) {
  return (
    <ul className="list" aria-label={label}>
      {transactions.map((tx) => (
        <li key={`${tx.from}->${tx.to}`} className="list-item">
          <span className="transfer list-item-main">
            <Avatar name={tx.from} size="sm" />
            <strong>{tx.from}</strong>
            <span className="transfer-arrow">→</span>
            <Avatar name={tx.to} size="sm" />
            <strong>{tx.to}</strong>
          </span>
          <span className="amount">{rupees(tx.amount)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Greedy next to the exact solver, for the balances just run. */
function BestPlan({ best }: { best: AlgorithmDemoResult["best"] }) {
  const beatsGreedy = best.method === "exact";
  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2>5. Can it be done in fewer?</h2>
          <p className="small muted">
            The exact solver looks for smaller sets of people whose balances cancel out among
            themselves. Every separate set saves one payment.
          </p>
        </div>
      </div>
      {beatsGreedy ? (
        <>
          <div className="before-after" style={{ marginBottom: "1rem" }}>
            <div className="stat-card">
              <span className="stat-label">Greedy</span>
              <span className="stat-value">{best.greedyTransactionCount}</span>
              <span className="small muted">transactions</span>
            </div>
            <span className="arrow" aria-hidden="true">
              →
            </span>
            <div className="stat-card">
              <span className="stat-label">Exact solver</span>
              <span className="stat-value amount-positive">{best.transactions.length}</span>
              <span className="small muted">
                {best.isMinimal ? "the fewest possible" : "the fewest found"}
              </span>
            </div>
          </div>
          <h3>Sets that settle among themselves</h3>
          <ul className="small" aria-label="Sets that settle among themselves">
            {best.groups.map((people) => (
              <li key={people[0]}>{people.join(", ")}</li>
            ))}
          </ul>
          <TransactionList label="Exact transactions" transactions={best.transactions} />
        </>
      ) : (
        best.isMinimal && (
          <p>
            <strong>No.</strong> Greedy's {best.greedyTransactionCount}{" "}
            {best.greedyTransactionCount === 1 ? "transaction is" : "transactions are"} already the
            fewest possible here.
          </p>
        )
      )}
      {!best.isMinimal && (
        <p className={beatsGreedy ? "small muted" : undefined}>
          There are too many people here to check every combination, so a plan with fewer
          transactions might exist.
        </p>
      )}
    </section>
  );
}

export function AlgorithmVisualizer() {
  const [rows, setRows] = useState<Row[]>(() => toRows(EXAMPLES[0].rows));
  const [result, setResult] = useState<AlgorithmDemoResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const names = rows.map((r) => r.name.trim());
  const nonWholeRows = rows.filter((r) => r.balance.trim() !== "" && !WHOLE_NUMBER.test(r.balance.trim()));
  // "Whole-number balance fix": balances used to go through parseInt, so
  // typing 12.5 was silently treated as 12 and the "sums to zero" check
  // then disagreed with what was on screen. Now a non-whole entry is
  // called out explicitly and blocks running instead of being truncated.
  const parsed = rows.map((r, i) => ({
    id: names[i],
    balance: WHOLE_NUMBER.test(r.balance.trim()) ? Number(r.balance.trim()) : 0,
  }));
  const sum = parsed.reduce((s, r) => s + r.balance, 0);
  const lowerNames = names.map((n) => n.toLowerCase()).filter(Boolean);
  const hasDuplicateNames = new Set(lowerNames).size !== lowerNames.length;
  const hasEmptyNames = names.some((n) => n === "");

  const problems: string[] = [];
  if (hasEmptyNames) problems.push("Every person needs a name.");
  if (hasDuplicateNames) problems.push("Names must be unique.");
  if (nonWholeRows.length > 0) problems.push("Balances must be whole rupees (no decimals).");
  if (nonWholeRows.length === 0 && sum !== 0) {
    problems.push(
      `Balances must add up to ₹0. Right now they add up to ${sum > 0 ? "+" : "−"}${rupees(sum)}.`
    );
  }
  const canRun = rows.length >= 2 && problems.length === 0;

  function update(next: Row[]) {
    setRows(next);
    setResult(null);
    setError(null);
  }

  function updateRow(key: number, field: "name" | "balance", value: string) {
    update(rows.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  }

  function addRow() {
    // Pre-fill with whatever makes the total zero, so adding a person
    // doesn't immediately break the "must sum to zero" rule.
    const fill = nonWholeRows.length === 0 && sum !== 0 ? -sum : 0;
    update([...rows, { key: nextKey++, name: "", balance: String(fill) }]);
  }

  function removeRow(key: number) {
    update(rows.filter((r) => r.key !== key));
  }

  async function handleRun() {
    if (!canRun) return;
    setRunning(true);
    setError(null);
    try {
      setResult(await optimizeSampleBalances(parsed));
    } catch (err) {
      setError(errorMessage(err, "Could not run the optimizer"));
    } finally {
      setRunning(false);
    }
  }

  const barMax = Math.max(1, ...parsed.map((r) => Math.abs(r.balance)));
  const rawDebts = parsed.filter((b) => b.balance < 0).length * parsed.filter((b) => b.balance > 0).length;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Settlement algorithm, step by step</h1>
          <p className="muted">
            Enter each person's net balance (positive means they're owed money, negative means they
            owe), then watch the greedy optimizer turn it into a short set of payments, and see
            whether an exact search can do it in fewer. No account needed.
          </p>
        </div>
      </div>

      <section className="card">
        <div className="card-header">
          <h2>1. People &amp; balances</h2>
          <div className="page-actions">
            {EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => update(toRows(ex.rows))}
              >
                {ex.label}
              </button>
            ))}
          </div>
        </div>

        <div className="algo-rows">
          {rows.map((row, i) => {
            const value = parsed[i].balance;
            const invalid = row.balance.trim() !== "" && !WHOLE_NUMBER.test(row.balance.trim());
            return (
              <div className="algo-row" key={row.key}>
                <input
                  type="text"
                  value={row.name}
                  onChange={(e) => updateRow(row.key, "name", e.target.value)}
                  placeholder="Name"
                  maxLength={20}
                  aria-label={`Person ${i + 1} name`}
                />
                <span className="input-prefix">
                  <span>₹</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={row.balance}
                    onChange={(e) => updateRow(row.key, "balance", e.target.value)}
                    aria-label={`Person ${i + 1} balance`}
                    aria-invalid={invalid}
                  />
                </span>
                <div className="balance-bar-track" aria-hidden="true">
                  <div
                    className={`balance-bar-fill ${value >= 0 ? "positive" : "negative"}`}
                    style={{ width: `${(Math.abs(value) / barMax) * 100}%` }}
                  />
                </div>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => removeRow(row.key)}
                  disabled={rows.length <= 2}
                  aria-label={`Remove person ${i + 1}`}
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>

        <div className="algo-controls">
          <button type="button" className="btn-sm" onClick={addRow} disabled={rows.length >= 30}>
            + Add person
          </button>
          <div className="validation-list" aria-live="polite">
            {problems.length === 0 ? (
              <span className="validation-ok">✓ Balances add up to ₹0. Ready to run.</span>
            ) : (
              problems.map((p) => (
                <span key={p} className="validation-error">
                  • {p}
                </span>
              ))
            )}
          </div>
          <SubmitButton
            type="button"
            busy={running}
            busyLabel="Running…"
            disabled={!canRun}
            onClick={handleRun}
          >
            Run optimizer
          </SubmitButton>
        </div>
        {error && (
          <div style={{ marginTop: "0.75rem" }}>
            <InlineError message={error} />
          </div>
        )}
      </section>

      {result && (
        <>
          <section className="card">
            <div className="card-header">
              <h2>2. Creditors &amp; debtors</h2>
            </div>
            <div className="two-col">
              <div>
                <h3>Owed money (creditors)</h3>
                {result.creditors.length === 0 ? (
                  <p className="small muted">None</p>
                ) : (
                  <ul className="list">
                    {result.creditors.map((c) => (
                      <li key={c.id} className="list-item">
                        <Avatar name={c.id} size="sm" />
                        <span className="list-item-main">{c.id}</span>
                        <span className="amount amount-positive">{rupees(c.balance)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h3>Owe money (debtors)</h3>
                {result.debtors.length === 0 ? (
                  <p className="small muted">None</p>
                ) : (
                  <ul className="list">
                    {result.debtors.map((d) => (
                      <li key={d.id} className="list-item">
                        <Avatar name={d.id} size="sm" />
                        <span className="list-item-main">{d.id}</span>
                        <span className="amount amount-negative">{rupees(d.balance)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <div>
                <h2>3. Matching decisions</h2>
                <p className="small muted">
                  Each step pairs the person who owes the most with the person owed the most, and
                  moves as much money as one of them needs.
                </p>
              </div>
            </div>
            {result.steps.length === 0 ? (
              <p className="muted">Nothing to match. Everyone's already at zero.</p>
            ) : (
              <ol className="steps">
                {result.steps.map((step, i) => (
                  <li key={step.step} className="demo-step" style={{ "--i": i } as CSSProperties}>
                    <strong>{step.from}</strong> pays <strong>{step.to}</strong>{" "}
                    <span className="amount">{rupees(step.amount)}</span>
                    <div className="step-detail">
                      {step.to}: owed {rupees(step.creditorRemainingBefore)} →{" "}
                      {rupees(step.creditorRemainingAfter)} · {step.from}: owes{" "}
                      {rupees(step.debtorRemainingBefore)} → {rupees(step.debtorRemainingAfter)}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="card">
            <div className="card-header">
              <h2>4. Greedy result</h2>
            </div>
            <div className="before-after" style={{ marginBottom: "1rem" }}>
              <div className="stat-card">
                <span className="stat-label">Without optimizing</span>
                <span className="stat-value">up to {rawDebts}</span>
                <span className="small muted">if every debtor paid every creditor directly</span>
              </div>
              <span className="arrow" aria-hidden="true">
                →
              </span>
              <div className="stat-card">
                <span className="stat-label">Optimized</span>
                <span className="stat-value amount-positive">{result.transactions.length}</span>
                <span className="small muted">
                  {result.transactions.length === 1 ? "transaction" : "transactions"}
                </span>
              </div>
            </div>
            {result.transactions.length === 0 ? (
              <p className="muted">Everyone is already settled.</p>
            ) : (
              <TransactionList label="Greedy transactions" transactions={result.transactions} />
            )}
          </section>

          {result.transactions.length > 0 && <BestPlan best={result.best} />}
        </>
      )}

      <SpeedComparison />
    </div>
  );
}
