const MIN_PASSWORD = 8;

/** Password input for sign-up and reset, with a live length hint. */
export function NewPasswordField({
  label,
  value,
  onChange,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}) {
  const missing = MIN_PASSWORD - value.length;
  const tooShort = value.length > 0 && missing > 0;
  return (
    <label className="field">
      {label}
      <input
        type="password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        minLength={MIN_PASSWORD}
        autoComplete="new-password"
        autoFocus={autoFocus}
        aria-invalid={tooShort}
      />
      <span className={tooShort ? "field-hint validation-error" : "field-hint"}>
        {tooShort
          ? `${missing} more character${missing === 1 ? "" : "s"} needed`
          : `At least ${MIN_PASSWORD} characters`}
      </span>
    </label>
  );
}
