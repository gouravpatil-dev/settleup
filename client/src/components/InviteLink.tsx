import { useState } from "react";
import { useAsync } from "../hooks/useAsync";
import { useConfirm } from "../hooks/useConfirm";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { useToast } from "../hooks/useToast";
import { errorMessage } from "../services/api";
import { createInvite, deleteInvite, getInvite } from "../services/invites";
import { formatTimestampDate } from "../utils/date";
import { InlineError } from "./ErrorState";
import { SubmitButton } from "./SubmitButton";

/** Phase 17: the group's invite link, shown to its owner. */
export function InviteLink({ groupId }: { groupId: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error: loadError, refetch } = useAsync(() => getInvite(groupId), [groupId]);
  useLiveRefresh(refetch, groupId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) return null;

  const invite = data?.invite ?? null;
  const url = invite ? `${window.location.origin}/join/${invite.token}` : "";

  async function change(action: () => Promise<unknown>, done: string, failed: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      toast.success(done);
      await refetch();
    } catch (err) {
      setError(errorMessage(err, failed));
    } finally {
      setBusy(false);
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Invite link copied");
    } catch {
      toast.error("Couldn't copy it. Select the link and copy it yourself.");
    }
  }

  async function handleReplace() {
    const ok = await confirm({
      title: "Make a new link?",
      message: "The current link will stop working for anyone who hasn't used it yet.",
      confirmLabel: "Make a new link",
    });
    if (ok) await change(() => createInvite(groupId), "New invite link ready", "Could not make a new link");
  }

  return (
    <div className="invite-link">
      <h3>Invite link</h3>
      {loadError ? (
        <InlineError message={loadError} />
      ) : invite ? (
        <>
          <p className="small muted">
            Anyone with this link can join until {formatTimestampDate(invite.expiresAt)}, so only
            send it to people you want in the group.
          </p>
          <div className="inline-form">
            <input
              type="text"
              readOnly
              value={url}
              aria-label="Invite link"
              onFocus={(e) => e.target.select()}
            />
            <button type="button" className="btn-primary" onClick={handleCopy}>
              Copy
            </button>
          </div>
          <div className="page-actions">
            <button type="button" className="btn-ghost btn-sm" onClick={handleReplace} disabled={busy}>
              Make a new link
            </button>
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() =>
                change(() => deleteInvite(groupId), "Invite link turned off", "Could not turn off the link")
              }
              disabled={busy}
            >
              Turn off
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="small muted">
            Send one link to everyone. People without an account can sign up from it.
          </p>
          <div>
            <SubmitButton
              type="button"
              className="btn-sm"
              busy={busy}
              busyLabel="Creating…"
              onClick={() => change(() => createInvite(groupId), "Invite link ready", "Could not create a link")}
            >
              Create invite link
            </SubmitButton>
          </div>
        </>
      )}
      {error && <InlineError message={error} onDismiss={() => setError(null)} />}
    </div>
  );
}
