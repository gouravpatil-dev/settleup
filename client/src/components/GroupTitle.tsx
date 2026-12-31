import { useState, type FormEvent } from "react";
import { useToast } from "../hooks/useToast";
import { renameGroup } from "../services/groups";
import { errorMessage } from "../services/api";
import { InlineError } from "./ErrorState";
import { SubmitButton } from "./SubmitButton";
import type { Group } from "../types";

interface Props {
  group: Group;
  canRename: boolean;
  onRenamed: () => Promise<void>;
}

/** The group's name, which the owner can change in place. */
export function GroupTitle({ group, canRename, onRenamed }: Props) {
  const toast = useToast();
  // null = not editing
  const [name, setName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function stop() {
    setName(null);
    setError(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const next = name?.trim();
    if (!next) return;
    if (next === group.name) return stop();
    setSaving(true);
    setError(null);
    try {
      await renameGroup(group.id, next);
      await onRenamed();
      toast.success(`Renamed to "${next}"`);
      stop();
    } catch (err) {
      setError(errorMessage(err, "Could not rename the group"));
    } finally {
      setSaving(false);
    }
  }

  if (name === null) {
    return (
      <div className="group-title">
        <h1>{group.name}</h1>
        {canRename && (
          <button type="button" className="btn-ghost btn-sm" onClick={() => setName(group.name)}>
            Rename
          </button>
        )}
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !saving) stop();
      }}
    >
      <div className="inline-form">
        <input
          type="text"
          aria-label="Group name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={100}
          autoFocus
        />
        <SubmitButton busy={saving} busyLabel="Saving…" disabled={!name.trim()}>
          Save
        </SubmitButton>
        <button type="button" className="btn-ghost" onClick={stop} disabled={saving}>
          Cancel
        </button>
      </div>
      {error && <InlineError message={error} />}
    </form>
  );
}
