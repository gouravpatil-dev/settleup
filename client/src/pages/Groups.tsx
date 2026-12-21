import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useAsync } from "../hooks/useAsync";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { useToast } from "../hooks/useToast";
import { createGroup } from "../services/groups";
import { listGroupsWithMyBalance } from "../services/summary";
import { errorMessage } from "../services/api";
import { SkeletonList } from "../components/LoadingState";
import { ErrorState, InlineError } from "../components/ErrorState";
import { EmptyState } from "../components/EmptyState";
import { GroupCard } from "../components/GroupCard";
import { SubmitButton } from "../components/SubmitButton";

export function Groups() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { data, loading, error, refetch } = useAsync(
    () => listGroupsWithMyBalance(user!.id),
    [user?.id]
  );
  useLiveRefresh(refetch);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    setCreateError(null);
    try {
      const { group } = await createGroup(name.trim());
      toast.success(`Created "${group.name}". Add people next.`);
      // Straight into the new group: the next thing anyone does is add members.
      navigate(`/groups/${group.id}`);
    } catch (err) {
      setCreateError(errorMessage(err, "Could not create the group"));
      setCreating(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Groups</h1>
          <p className="muted">Each group keeps its own expenses and balances.</p>
        </div>
      </div>

      <section className="card">
        <form className="form" onSubmit={handleCreate}>
          <label className="field" htmlFor="new-group-name">
            Start a new group
          </label>
          <div className="inline-form">
            <input
              id="new-group-name"
              type="text"
              placeholder="e.g. Goa trip, Flat 302, Friday dinners"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
            />
            <SubmitButton busy={creating} busyLabel="Creating…" disabled={!name.trim()}>
              Create group
            </SubmitButton>
          </div>
          {createError && <InlineError message={createError} />}
        </form>
      </section>

      {loading && <SkeletonList rows={2} height={110} />}
      {error && <ErrorState message={error} onRetry={refetch} />}

      {data && data.length === 0 && (
        <EmptyState icon="👥" title="No groups yet">
          <p>Create one above to get started.</p>
        </EmptyState>
      )}

      {data && data.length > 0 && (
        <div className="group-grid">
          {data.map(({ group, myBalance }) => (
            <GroupCard key={group.id} group={group} myBalance={myBalance} />
          ))}
        </div>
      )}
    </div>
  );
}
