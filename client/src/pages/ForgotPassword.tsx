import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { requestPasswordReset } from "../services/auth";
import { errorMessage } from "../services/api";
import { BrandMark } from "../components/BrandMark";
import { InlineError } from "../components/ErrorState";
import { SubmitButton } from "../components/SubmitButton";

export function ForgotPassword() {
  const location = useLocation();
  const [email, setEmail] = useState(
    (location.state as { email?: string } | null)?.email ?? ""
  );
  const [sentVia, setSentVia] = useState<"email" | "log" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      setSentVia((await requestPasswordReset(email.trim())).delivery);
    } catch (err) {
      setError(errorMessage(err, "Something went wrong. Please try again."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="card auth-card">
        <BrandMark className="auth-brand" />
        {sentVia ? (
          <div role="status">
            <h1>{sentVia === "email" ? "Check your email" : "Check the server's terminal"}</h1>
            <p className="muted">
              If {email.trim()} has an account,{" "}
              {sentVia === "email"
                ? "a link to choose a new password is on its way. It works for an hour. If you can't find it, look in your spam folder."
                : "the reset link was printed there, because email isn't set up on this server yet."}
            </p>
          </div>
        ) : (
          <>
            <div>
              <h1>Forgot your password?</h1>
              <p className="muted">Enter your email and we'll send you a link to choose a new one.</p>
            </div>
            <form className="form" onSubmit={handleSubmit}>
              <label className="field">
                Email
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  autoFocus
                  placeholder="you@example.com"
                />
              </label>
              {error && <InlineError message={error} />}
              <SubmitButton busy={submitting} busyLabel="Sending…" className="btn-primary btn-block">
                Send reset link
              </SubmitButton>
            </form>
          </>
        )}
        <p className="auth-switch">
          <Link to="/login">Back to log in</Link>
        </p>
      </div>
    </div>
  );
}
