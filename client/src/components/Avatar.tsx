import { colorFor, initials } from "../utils/avatar";

export function Avatar({
  name,
  seed,
  size = "md",
}: {
  name: string;
  /** Defaults to the name; pass a user id for colours that survive renames. */
  seed?: string;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span
      className={`avatar${size === "md" ? "" : ` avatar-${size}`}`}
      style={{ background: colorFor(seed ?? name) }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}
