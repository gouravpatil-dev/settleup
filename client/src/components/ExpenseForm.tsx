import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../hooks/useToast";
import {
  createExpense,
  RECEIPT_ACCEPT,
  receiptFileProblem,
  updateExpense,
  uploadReceipt,
  type CreateExpenseParticipant,
} from "../services/expenses";
import { createRecurring } from "../services/recurring";
import { REPEAT_OPTIONS } from "../utils/recurring";
import { errorMessage } from "../services/api";
import { InlineError } from "./ErrorState";
import { Avatar } from "./Avatar";
import { SubmitButton } from "./SubmitButton";
import { toMajorUnits, toMinorUnits, formatCurrency } from "../utils/currency";
import { todayLocalIso } from "../utils/date";
import { apportion } from "../utils/split";
import type { Expense, GroupMember, SplitType } from "../types";

const SPLIT_TYPES: Array<{ value: SplitType; label: string; hint: string }> = [
  { value: "equal", label: "Equally", hint: "Everyone selected pays the same share." },
  { value: "exact", label: "Exact", hint: "Type exactly how much each person owes." },
  { value: "percentage", label: "Percent", hint: "Give each person a percentage; they must add up to 100%." },
  { value: "shares", label: "Shares", hint: "e.g. 2 shares for a couple, 1 for everyone else." },
];

function parseNumber(value: string | undefined): number {
  const n = parseFloat(value ?? "");
  return Number.isFinite(n) ? n : 0;
}

/** What the per-person boxes hold for a saved expense, as the user would have typed it. */
function savedSplitValues(expense: Expense): Record<string, string> {
  return Object.fromEntries(
    expense.participants.map((p) => {
      if (expense.splitType === "exact") return [p.userId, String(toMajorUnits(p.amount))];
      if (expense.splitType === "percentage") return [p.userId, String(p.percentage ?? "")];
      if (expense.splitType === "shares") return [p.userId, String(p.shares ?? "")];
      return [p.userId, ""];
    })
  );
}

/**
 * Everyone who can be on the expense. When editing, the people already on
 * it come first, in their saved order (the server gives the odd paise to
 * whoever is first, so the preview matches), including anyone who has
 * since left the group.
 */
function peopleFor(members: GroupMember[], expense?: Expense): Array<{ userId: string; name: string }> {
  if (!expense) return members;
  const names = new Map(members.map((m) => [m.userId, m.name]));
  const ids = new Set([
    ...expense.participants.map((p) => p.userId),
    ...(names.has(expense.paidBy) ? [] : [expense.paidBy]),
    ...members.map((m) => m.userId),
  ]);
  return [...ids].map((userId) => ({ userId, name: names.get(userId) ?? "Former member" }));
}

interface Props {
  groupId: string;
  members: GroupMember[];
  /** The expense to change. Without one, the form adds a new expense. */
  expense?: Expense;
}

/** The add and edit expense form. Fields start from `expense` and are the user's from then on. */
export function ExpenseForm({ groupId, members, expense }: Props) {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [description, setDescription] = useState(expense?.description ?? "");
  // rupees, as typed
  const [amount, setAmount] = useState(expense ? String(toMajorUnits(expense.amount)) : "");
  const [paidByChoice, setPaidBy] = useState(expense?.paidBy ?? "");
  const [date, setDate] = useState(() => expense?.date ?? todayLocalIso());
  const [category, setCategory] = useState(expense?.category ?? "");
  const [notes, setNotes] = useState(expense?.notes ?? "");
  const [splitType, setSplitType] = useState<SplitType>(expense?.splitType ?? "equal");
  // null = "not touched yet", which means everyone is included.
  const [participantChoice, setParticipantIds] = useState<Set<string> | null>(() =>
    expense ? new Set(expense.participants.map((p) => p.userId)) : null
  );
  const [splitValues, setSplitValues] = useState<Record<string, string>>(() =>
    expense ? savedSplitValues(expense) : {}
  );
  // Phase 12: repeat on a schedule, and/or attach a receipt.
  const [repeat, setRepeat] = useState(() =>
    !expense && REPEAT_OPTIONS.some((o) => o.value === searchParams.get("repeat"))
      ? searchParams.get("repeat")!
      : "none"
  );
  const [endDate, setEndDate] = useState("");
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [triedSubmit, setTriedSubmit] = useState(false);

  const backTo = expense ? `/groups/${groupId}/expenses/${expense.id}` : `/groups/${groupId}`;
  const people = peopleFor(members, expense);
  const participantIds = participantChoice ?? new Set(people.map((m) => m.userId));
  // Payer defaults to *you* (by far the most common case) rather than
  // whoever happened to join the group first.
  const paidBy =
    paidByChoice ||
    (members.some((m) => m.userId === user?.id) ? user!.id : (members[0]?.userId ?? ""));

  const amountRupees = parseNumber(amount);
  const amountMinor = toMinorUnits(amountRupees);
  const selected = people.filter((m) => participantIds.has(m.userId));

  function toggleParticipant(userId: string) {
    setParticipantIds(() => {
      const next = new Set(participantIds);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  function handleSplitTypeChange(next: SplitType) {
    setSplitType(next);
    // Sensible starting values so the user edits rather than fills from blank.
    if (next === "shares") {
      setSplitValues(Object.fromEntries(selected.map((m) => [m.userId, "1"])));
    } else if (next === "percentage" && selected.length > 0) {
      const each = apportion(10000, selected.map(() => 1)); // basis points
      setSplitValues(Object.fromEntries(selected.map((m, i) => [m.userId, (each[i] / 100).toString()])));
    } else {
      setSplitValues({});
    }
  }

  // Per-person preview + validity for the chosen split.
  const split = (() => {
    const values = selected.map((m) => parseNumber(splitValues[m.userId]));
    if (splitType === "equal") {
      return {
        valid: selected.length > 0,
        shares: apportion(amountMinor, selected.map(() => 1)),
        message: selected.length > 0 ? "" : "Pick at least one person to split with",
      };
    }
    if (splitType === "exact") {
      const assigned = values.reduce((s, v) => s + toMinorUnits(v), 0);
      const left = amountMinor - assigned;
      return {
        valid: amountMinor > 0 && left === 0,
        shares: values.map(toMinorUnits),
        message:
          left === 0
            ? `All ${formatCurrency(amountMinor)} assigned`
            : left > 0
              ? `${formatCurrency(left)} left to assign`
              : `${formatCurrency(-left)} over the total`,
      };
    }
    if (splitType === "percentage") {
      const sum = values.reduce((s, v) => s + v, 0);
      const ok = Math.abs(sum - 100) < 0.01 && values.every((v) => v > 0);
      return {
        valid: ok,
        shares: apportion(amountMinor, values),
        message: values.some((v) => v <= 0)
          ? "Every selected person needs a percentage above 0"
          : `${+sum.toFixed(2)}% of 100%${ok ? "" : ` (${+(100 - sum).toFixed(2)}% ${sum < 100 ? "left" : "too much"})`}`,
      };
    }
    const whole = values.every((v) => Number.isInteger(v) && v > 0);
    return {
      valid: selected.length > 0 && whole,
      shares: whole ? apportion(amountMinor, values) : values.map(() => 0),
      message: whole
        ? `${values.reduce((s, v) => s + v, 0)} shares in total`
        : "Every selected person needs a whole number of shares (1 or more)",
    };
  })();

  const problems: string[] = [];
  if (!description.trim()) problems.push("Add a description");
  if (amountMinor <= 0) problems.push("Enter an amount above ₹0");
  if (selected.length === 0) problems.push("Pick at least one person to split with");
  if (!split.valid && split.message && selected.length > 0) problems.push(split.message);

  const repeatOption = REPEAT_OPTIONS.find((o) => o.value === repeat) ?? REPEAT_OPTIONS[0];
  const repeating = repeatOption.frequency !== null;
  if (repeating && endDate && endDate < date) problems.push("The end date can't be before the first date");
  const receiptProblem = !repeating && receiptFile ? receiptFileProblem(receiptFile) : null;
  if (receiptProblem) problems.push(receiptProblem);

  const canSubmit = problems.length === 0 && !!paidBy && !submitting;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setTriedSubmit(true);
    if (!canSubmit) return;

    let participants: CreateExpenseParticipant[];
    if (splitType === "equal") {
      participants = selected.map((m) => ({ userId: m.userId }));
    } else if (splitType === "exact") {
      participants = selected.map((m) => ({
        userId: m.userId,
        amount: toMinorUnits(parseNumber(splitValues[m.userId])),
      }));
    } else if (splitType === "percentage") {
      participants = selected.map((m) => ({
        userId: m.userId,
        percentage: parseNumber(splitValues[m.userId]),
      }));
    } else {
      participants = selected.map((m) => ({
        userId: m.userId,
        shares: parseInt(splitValues[m.userId] ?? "", 10) || 0,
      }));
    }

    setSubmitting(true);
    setSubmitError(null);
    const common = {
      description: description.trim(),
      amount: amountMinor,
      paidBy,
      category: category.trim() || undefined,
      notes: notes.trim() || undefined,
      splitType,
      participants,
    };
    try {
      if (expense) {
        const res = await updateExpense(groupId, expense.id, {
          ...common,
          date,
          currency: expense.currency,
        });
        toast.success(`Saved "${res.expense.description}" (${formatCurrency(res.expense.amount)})`);
        navigate(backTo);
        return;
      }

      if (repeatOption.frequency) {
        const res = await createRecurring(groupId, {
          ...common,
          frequency: repeatOption.frequency,
          interval: repeatOption.interval,
          startDate: date,
          endDate: endDate || undefined,
        });
        const added = res.generated.length;
        toast.success(
          `"${res.recurring.description}" will repeat ${repeatOption.label.toLowerCase()}` +
            (added > 0 ? ` (${added} added so far)` : "")
        );
        navigate(`/groups/${groupId}/recurring`);
        return;
      }

      const res = await createExpense(groupId, { ...common, date });
      if (receiptFile) {
        try {
          await uploadReceipt(groupId, res.expense.id, receiptFile);
        } catch (err) {
          // The expense is saved; don't lose it over the attachment.
          toast.error(`Expense saved, but the receipt didn't upload: ${errorMessage(err, "please try again")}`);
          navigate(`/groups/${groupId}/expenses/${res.expense.id}`);
          return;
        }
      }
      toast.success(`Added "${res.expense.description}" (${formatCurrency(res.expense.amount)})`);
      navigate(`/groups/${groupId}`);
    } catch (err) {
      setSubmitError(errorMessage(err, "Could not save the expense"));
      setSubmitting(false);
    }
  }

  const payerName = people.find((m) => m.userId === paidBy)?.name ?? "—";
  const activeType = SPLIT_TYPES.find((t) => t.value === splitType)!;

  return (
    <form className="form" onSubmit={handleSubmit} noValidate>
      <section className="card form">
        <label className="field">
          What was it for?
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={200}
            placeholder="e.g. Dinner at Toit"
            aria-invalid={triedSubmit && !description.trim()}
            autoFocus
          />
        </label>

        <div className="field-row">
          <label className="field">
            Amount
            <span className="input-prefix">
              <span>₹</span>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                aria-invalid={triedSubmit && amountMinor <= 0}
              />
            </span>
          </label>
          <label className="field">
            Paid by
            <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
              {people.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.userId === user?.id ? `${m.name} (you)` : m.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="field-row">
          <label className="field">
            {repeating ? "First date" : "Date"}
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <label className="field">
            Category (optional)
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              maxLength={50}
              placeholder="Food, travel, rent…"
            />
          </label>
        </div>

        <label className="field">
          Notes (optional)
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={1000}
            rows={2}
            placeholder="Anything the group should know"
          />
        </label>

        {!expense && (
          <div className="field-row">
            <label className="field">
              Repeat
              <select value={repeat} onChange={(e) => setRepeat(e.target.value)}>
                {REPEAT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              {repeating && (
                <span className="field-hint">
                  Added automatically on each date, starting with the first date.
                </span>
              )}
            </label>
            {repeating ? (
              <label className="field">
                Ends (optional)
                <input
                  type="date"
                  value={endDate}
                  min={date}
                  onChange={(e) => setEndDate(e.target.value)}
                />
                <span className="field-hint">Leave empty to keep going until you stop it.</span>
              </label>
            ) : (
              <label className="field">
                Receipt (optional)
                <input
                  type="file"
                  accept={RECEIPT_ACCEPT}
                  onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                  aria-invalid={!!receiptProblem}
                />
                <span className="field-hint">
                  {receiptProblem ?? "Photo or PDF of the bill, up to 2 MB."}
                </span>
              </label>
            )}
          </div>
        )}
      </section>

      <section className="card form">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h2>Split between</h2>
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={() =>
              setParticipantIds(
                selected.length === people.length ? new Set() : new Set(people.map((m) => m.userId))
              )
            }
          >
            {selected.length === people.length ? "Clear all" : "Select all"}
          </button>
        </div>
        <div className="chip-grid">
          {people.map((m) => {
            const on = participantIds.has(m.userId);
            return (
              <label key={m.userId} className={`chip${on ? " selected" : ""}`}>
                <input type="checkbox" checked={on} onChange={() => toggleParticipant(m.userId)} />
                <Avatar name={m.name} seed={m.userId} size="sm" />
                {m.name}
              </label>
            );
          })}
        </div>

        <div className="field">
          How should it be split?
          <div className="segmented" role="radiogroup" aria-label="Split type">
            {SPLIT_TYPES.map((t) => (
              <label key={t.value}>
                <input
                  type="radio"
                  name="splitType"
                  value={t.value}
                  checked={splitType === t.value}
                  onChange={() => handleSplitTypeChange(t.value)}
                />
                <span>{t.label}</span>
              </label>
            ))}
          </div>
          <span className="field-hint">{activeType.hint}</span>
        </div>

        {selected.length > 0 && (
          <div className="split-rows">
            {selected.map((m, i) => (
              <div key={m.userId} className="split-row">
                <span style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <Avatar name={m.name} seed={m.userId} size="sm" />
                  {m.name}
                </span>
                {splitType === "equal" ? (
                  <span />
                ) : (
                  <span className={splitType === "exact" ? "input-prefix" : undefined}>
                    {splitType === "exact" && <span>₹</span>}
                    <input
                      type="number"
                      inputMode="decimal"
                      step={splitType === "shares" ? "1" : "0.01"}
                      min="0"
                      aria-label={`${m.name}'s ${splitType === "exact" ? "amount" : splitType === "percentage" ? "percentage" : "shares"}`}
                      value={splitValues[m.userId] ?? ""}
                      placeholder={splitType === "percentage" ? "%" : "0"}
                      onChange={(e) =>
                        setSplitValues((prev) => ({ ...prev, [m.userId]: e.target.value }))
                      }
                    />
                  </span>
                )}
                <span className="share-preview">{formatCurrency(split.shares[i] ?? 0)}</span>
              </div>
            ))}
          </div>
        )}

        {splitType !== "equal" && split.message && (
          <p className={split.valid ? "validation-ok" : "validation-error"}>
            {split.valid ? "✓" : "•"} {split.message}
          </p>
        )}
      </section>

      <section className="expense-review" aria-live="polite">
        <strong>
          {description.trim() || "Untitled expense"} · {formatCurrency(amountMinor)}
        </strong>
        <span className="small muted">
          {payerName} paid, split {activeType.label.toLowerCase()} between {selected.length}{" "}
          {selected.length === 1 ? "person" : "people"}
          {repeating ? `, ${repeatOption.label.toLowerCase()}` : ""}.
        </span>
      </section>

      {triedSubmit && problems.length > 0 && (
        <InlineError message={`Before saving: ${problems.join(" · ")}`} />
      )}
      {submitError && <InlineError message={submitError} />}

      <div className="page-actions">
        <SubmitButton busy={submitting} busyLabel="Saving…" disabled={submitting}>
          {expense ? "Save changes" : repeating ? "Save recurring expense" : "Save expense"}
        </SubmitButton>
        <Link to={backTo} className="btn btn-ghost">
          Cancel
        </Link>
      </div>
    </form>
  );
}
