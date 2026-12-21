import { Link } from "react-router-dom";
import { EmptyState } from "../components/EmptyState";

export function NotFound() {
  return (
    <EmptyState icon="🧭" title="Page not found">
      <p>That page doesn't exist, or it may have moved.</p>
      <Link to="/" className="btn btn-primary">
        Back to dashboard
      </Link>
    </EmptyState>
  );
}
