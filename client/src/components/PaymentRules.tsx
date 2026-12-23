import { useState, type FormEvent } from "react";
import { useToast } from "../hooks/useToast";
import { addPaymentRule, deletePaymentRule } from "../services/paymentRules";
import { errorMessage } from "../services/api";
import { InlineError } from "./ErrorState";
import { SubmitButton } from "./SubmitButton";
import type { GroupMember, PaymentRule } from "../types";

interface Props {
  groupId: string;
  rules: PaymentRule[];
  members: GroupMember[];
  myId: string;
  isOwner: boolean;
  /** Called after a change, to reload the plan the rules affect. */
  onChange: () => Promise<void>;
}

/** Phase 14: pairs of people the suggested payments should keep apart. */
export function PaymentRules({ groupId, rules, members, myId, isOwner, onChange }: Props) {
  const toast = useToast();
  // Only the owner can add a rule about two other people, so everyone
  // else is always the first person.
  const [first, setFirst] = useState(myId);
  const [second, setSecond] = useState("");
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const label = (userId: string, name: string) => (userId === myId ? `${name} (you)` : name);
  const canAdd = first !== "" && second !== "" && first !== second;

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    if (!canAdd) return;
    setSaving(true);
    setError(null);
    try {
      await addPaymentRule(groupId, [first, second]);
      setSecond("");
      toast.success("Rule added and payments updated");
      await onChange();
    } catch (err) {
      setError(errorMessage(err, "Could not add the rule"));
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(rule: PaymentRule) {
    setRemovingId(rule.id);
    setError(null);
    try {
      await deletePaymentRule(groupId, rule.id);
      toast.success("Rule removed and payments updated");
      await onChange();
    } catch (err) {
      setError(errorMessage(err, "Could not remove the rule"));
    } finally {
      setRemovingId(null);
    }
  }

  const options = (exclude: string) =>
    members
      .filter((m) => m.userId !== exclude)
      .map((m) => (
        <option key={m.userId} value={m.userId}>
          {label(m.userId, m.name)}
        </option>
      ));

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2>Payment rules</h2>
          <p className="small muted">
            Keep two people from being asked to pay each other. Everyone in the group can see these.
          </p>
        </div>
      </div>

      {rules.length > 0 && (
        <ul className="list" aria-label="Payment rules">
          {rules.map((rule) => {
            const [a, b] = rule.people.map((p) => label(p.userId, p.name));
            return (
              <li key={rule.id} className="list-item">
                <span className="list-item-main">
                  <span>
                    <strong>{a}</strong> and <strong>{b}</strong> don't pay each other
                  </span>
                </span>
                {(rule.createdBy === myId || isOwner) && (
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => handleRemove(rule)}
                    disabled={removingId === rule.id}
                    aria-label={`Remove the rule for ${a} and ${b}`}
                  >
                    {removingId === rule.id ? "Removing…" : "Remove"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {members.length > 1 && (
        <form className="payment-rule-form" onSubmit={handleAdd}>
          {isOwner ? (
            <select
              value={first}
              onChange={(e) => {
                setFirst(e.target.value);
                if (e.target.value === second) setSecond("");
              }}
              aria-label="First person"
            >
              {options("")}
            </select>
          ) : (
            <strong>You</strong>
          )}
          <span className="muted">and</span>
          <select value={second} onChange={(e) => setSecond(e.target.value)} aria-label="Second person">
            <option value="">Choose someone…</option>
            {options(first)}
          </select>
          <SubmitButton busy={saving} busyLabel="Adding…" className="btn-sm" disabled={!canAdd}>
            Add rule
          </SubmitButton>
        </form>
      )}
      {error && (
        <div style={{ marginTop: "0.75rem" }}>
          <InlineError message={error} onDismiss={() => setError(null)} />
        </div>
      )}
    </section>
  );
}
