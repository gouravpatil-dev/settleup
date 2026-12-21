/**
 * Full-area error, for when a whole page or section failed to load.
 * For an error tied to one action (a form submit, a button), use
 * <InlineError> next to the control instead.
 */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state state-error" role="alert">
      <span className="empty-icon" aria-hidden="true">
        ⚠️
      </span>
      <p>{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function InlineError({ message, onDismiss }: { message: string; onDismiss?: () => void }) {
  return (
    <div className="alert" role="alert">
      <span className="alert-icon" aria-hidden="true">
        !
      </span>
      <span className="alert-body">{message}</span>
      {onDismiss && (
        <button type="button" className="btn-ghost btn-sm" onClick={onDismiss} aria-label="Dismiss">
          ✕
        </button>
      )}
    </div>
  );
}
