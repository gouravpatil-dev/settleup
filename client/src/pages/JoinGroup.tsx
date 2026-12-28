import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAsync } from "../hooks/useAsync";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../hooks/useToast";
import { errorMessage } from "../services/api";
import { acceptInvite, previewInvite } from "../services/invites";
import { BrandMark } from "../components/BrandMark";
import { InlineError } from "../components/ErrorState";
import { LoadingState } from "../components/LoadingState";
import { SubmitButton } from "../components/SubmitButton";

/** Phase 17: where an invite link lands, logged in or not. */
export function JoinGroup() {
  const { token = "" } = useParams<{ token: string }>();
  const { user, loading: checkingSession } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { data, loading, error: loadError } = useAsync(() => previewInvite(token), [token]);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading || checkingSession) return <LoadingState label="Opening your invite…" />;

  async function handleJoin() {
    setJoining(true);
    setError(null);
    try {
      const { group, joined } = await acceptInvite(token);
      if (joined) toast.success(`You joined ${group.name}`);
      else toast.info(`You're already in ${group.name}`);
      navigate(`/groups/${group.id}`, { replace: true });
    } catch (err) {
      setError(errorMessage(err, "Could not join the group"));
      setJoining(false);
    }
  }

  // Login and sign-up send people back here afterwards.
  const comeBack = { from: { pathname: `/join/${token}` } };
  const invite = data?.invite;

  return (
    <div className="auth-page">
      <div className="card auth-card">
        <BrandMark className="auth-brand" />
        {invite ? (
          <>
            <div>
              <h1>Join {invite.groupName}</h1>
              <p className="muted">
                {invite.invitedBy} invited you to share expenses in this group.{" "}
                {invite.memberCount} {invite.memberCount === 1 ? "member" : "members"} so far.
              </p>
            </div>
            {error && <InlineError message={error} />}
            {user ? (
              <>
                <SubmitButton
                  type="button"
                  busy={joining}
                  busyLabel="Joining…"
                  className="btn-primary btn-block"
                  onClick={handleJoin}
                >
                  Join group
                </SubmitButton>
                <p className="auth-switch">
                  Joining as {user.name} ({user.email})
                </p>
              </>
            ) : (
              <>
                <Link to="/register" state={comeBack} className="btn btn-primary btn-block">
                  Sign up to join
                </Link>
                <p className="auth-switch">
                  Already have an account?{" "}
                  <Link to="/login" state={comeBack}>
                    Log in
                  </Link>
                </p>
              </>
            )}
          </>
        ) : (
          <>
            <h1>Can't open this invite</h1>
            <InlineError message={loadError ?? "Something went wrong"} />
            <p className="auth-switch">
              <Link to="/">Go to SettleUp</Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
