export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="state state-loading" role="status" aria-live="polite">
      <div className="spinner" aria-hidden="true" />
      <p>{label}</p>
    </div>
  );
}

/** Placeholder blocks shown while a list loads, so the layout doesn't jump. */
export function SkeletonList({ rows = 3, height = 56 }: { rows?: number; height?: number }) {
  return (
    <div className="page" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" style={{ height }} />
      ))}
    </div>
  );
}
