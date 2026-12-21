import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../hooks/useToast";
import { errorMessage } from "../services/api";
import { InlineError } from "../components/ErrorState";
import { LoadingState } from "../components/LoadingState";
import { SubmitButton } from "../components/SubmitButton";
import { BrandMark } from "../components/BrandMark";

const MIN_PASSWORD = 8;

export function Register() {
  const { user, loading, register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (loading) return <LoadingState label="Checking your session…" />;
  if (user && !submitting) return <Navigate to="/" replace />;

  const passwordTooShort = password.length > 0 && password.length < MIN_PASSWORD;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await register(email.trim(), name.trim(), password);
      toast.success(`Welcome to SettleUp, ${name.trim().split(" ")[0]}!`);
      navigate("/", { replace: true });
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
          <label className="field">
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={MIN_PASSWORD}
              autoComplete="new-password"
              aria-invalid={passwordTooShort}
            />
            <span className={passwordTooShort ? "field-hint validation-error" : "field-hint"}>
              {passwordTooShort
                ? `${MIN_PASSWORD - password.length} more character${MIN_PASSWORD - password.length === 1 ? "" : "s"} needed`
                : `At least ${MIN_PASSWORD} characters`}
            </span>
          </label>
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
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </div>
    </div>
  );
}
