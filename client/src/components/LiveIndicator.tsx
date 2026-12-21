import { useRealtime } from "../hooks/useRealtime";

const LABELS = {
  live: { text: "Live", title: "Changes other members make show up here automatically" },
  connecting: { text: "Connecting…", title: "Connecting to live updates" },
  reconnecting: {
    text: "Reconnecting…",
    title: "Live updates paused. The page will catch up when the connection is back.",
  },
} as const;

/** Small status pill in the nav bar. Hidden when logged out. */
export function LiveIndicator() {
  const { status } = useRealtime();
  if (status === "off") return null;
  const label = LABELS[status];
  return (
    <span className={`live-indicator live-${status}`} title={label.title} role="status">
      <span className="live-dot" aria-hidden="true" />
      <span className="live-text">{label.text}</span>
    </span>
  );
}
