import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../hooks/useToast";
import { ApiError, errorMessage } from "../services/api";
import { BrandMark } from "../components/BrandMark";
import { InlineError } from "../components/ErrorState";
import { NewPasswordField } from "../components/NewPasswordField";
import { SubmitButton } from "../components/SubmitButton";

/** Opened from the emailed link: /reset-password#token=… */
export function ResetPassword() {
  const { resetPassword } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const token = new URLSearchParams(hash.slice(1)).get("token");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [linkUsedUp, setLinkUsedUp] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError(null);
    setSubmitting(true);
    try {
      await resetPassword(token, password);
      toast.success("Password changed. Any other devices have been logged out.");
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) setLinkUsedUp(true);
      else setError(errorMessage(err, "Something went wrong. Please try again."));
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="card auth-card">
        <BrandMark className="auth-brand" />
        {!token || linkUsedUp ? (
          <>
            <div>
              <h1>This link doesn't work</h1>
              <p className="muted">
                {token
                  ? "It has expired or was already used."
                  : "Part of it is missing. Try copying the whole link from the email."}
              </p>
            </div>
            <Link to="/forgot-password" className="btn btn-primary btn-block">
              Get a new link
            </Link>
          </>
        ) : (
          <>
            <div>
              <h1>Choose a new password</h1>
              <p className="muted">You'll be logged in here and logged out everywhere else.</p>
            </div>
            <form className="form" onSubmit={handleSubmit}>
              <NewPasswordField label="New password" value={password} onChange={setPassword} autoFocus />
              {error && <InlineError message={error} />}
              <SubmitButton busy={submitting} busyLabel="Saving…" className="btn-primary btn-block">
                Change password
              </SubmitButton>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
