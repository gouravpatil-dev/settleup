import type { ButtonHTMLAttributes, ReactNode } from "react";

/** A button that shows a spinner and a busy label while its action runs. */
export function SubmitButton({
  busy,
  busyLabel,
  children,
  className = "btn-primary",
  disabled,
  type = "submit",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  busy: boolean;
  busyLabel: string;
  children: ReactNode;
}) {
  return (
    <button {...rest} type={type} className={className} disabled={disabled || busy} aria-busy={busy}>
      {busy && <span className="btn-spinner" aria-hidden="true" />}
      {busy ? busyLabel : children}
    </button>
  );
}
