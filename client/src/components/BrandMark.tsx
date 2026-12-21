import { Link } from "react-router-dom";

export function BrandMark({ className = "navbar-brand" }: { className?: string }) {
  return (
    <Link to="/" className={className} aria-label="SettleUp home">
      <span className="brand-mark" aria-hidden="true">
        ₹
      </span>
      SettleUp
    </Link>
  );
}
