import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../hooks/useToast";
import { errorMessage } from "../services/api";
import { InlineError } from "../components/ErrorState";
import { LoadingState } from "../components/LoadingState";
import { NewPasswordField } from "../components/NewPasswordField";
import { SubmitButton } from "../components/SubmitButton";
import { BrandMark } from "../components/BrandMark";

export function Register() {
  const { user, loading, register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Set when an invite link sent them here, so they end up back at it.
  const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ?? "/";

  if (loading) return <LoadingState label="Checking your session…" />;
  if (user && !submitting) return <Navigate to={from} replace />;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await register(email.trim(), name.trim(), password);
      toast.success(`Welcome to SettleUp, ${name.trim().split(" ")[0]}!`);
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
          <h1>Create your account</h1>
          <p className="muted">Split expenses with friends and settle up in fewer payments.</p>
        </div>
        <form className="form" onSubmit={handleSubmit}>
          <label className="field">
            Name
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={100}
              autoComplete="name"
              autoFocus
            />
          </label>
          <label className="field">
            Email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              placeholder="you@example.com"
            />
          </label>
          <NewPasswordField label="Password" value={password} onChange={setPassword} />
          {error && <InlineError message={error} />}
          <SubmitButton
            busy={submitting}
            busyLabel="Creating account…"
            className="btn-primary btn-block"
          >
            Create account
          </SubmitButton>
        </form>
        <p className="auth-switch">
          Already have an account? <Link to="/login" state={location.state}>Log in</Link>
        </p>
      </div>
    </div>
  );
}
