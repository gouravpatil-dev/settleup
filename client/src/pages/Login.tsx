import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { errorMessage } from "../services/api";
import { InlineError } from "../components/ErrorState";
import { LoadingState } from "../components/LoadingState";
import { SubmitButton } from "../components/SubmitButton";
import { BrandMark } from "../components/BrandMark";

export function Login() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ?? "/";

  if (loading) return <LoadingState label="Checking your session…" />;
  // Already logged in (e.g. back button, bookmarked /login): don't show the form.
  if (user && !submitting) return <Navigate to={from} replace />;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(errorMessage(err, "Something went wrong. Please try again."));
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="card auth-card">
        <BrandMark className="auth-brand" />
        <div>
          <h1>Welcome back</h1>
          <p className="muted">Log in to see your groups and balances.</p>
        </div>
        <form className="form" onSubmit={handleSubmit} noValidate={false}>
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
          <label className="field">
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
          </label>
          <p className="small">
            <Link to="/forgot-password" state={{ email: email.trim() }}>
              Forgot your password?
            </Link>
          </p>
          {error && <InlineError message={error} />}
          <SubmitButton busy={submitting} busyLabel="Logging in…" className="btn-primary btn-block">
            Log in
          </SubmitButton>
        </form>
        <p className="auth-switch">
          Don't have an account? <Link to="/register" state={location.state}>Sign up</Link>
        </p>
        <p className="auth-footer">
          <Link to="/algorithm">Try the settlement algorithm demo, no account needed →</Link>
        </p>
      </div>
    </div>
  );
}
