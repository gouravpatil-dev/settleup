import { Link } from "react-router-dom";
import { colorFor } from "../utils/avatar";
import { formatCurrency } from "../utils/currency";
import type { Group } from "../types";

/** `myBalance` is undefined while unknown (still loading, or failed). */
export function GroupCard({ group, myBalance }: { group: Group; myBalance?: number }) {
  return (
    <Link to={`/groups/${group.id}`} className="group-card">
      <span className="group-card-icon" style={{ background: colorFor(group.id) }} aria-hidden="true">
        {group.name.trim().charAt(0).toUpperCase() || "#"}
      </span>
      <span className="group-card-name">{group.name}</span>
      <BalanceBadge balance={myBalance} />
    </Link>
  );
}

function BalanceBadge({ balance }: { balance?: number }) {
  if (balance === undefined) return <span className="badge">View group</span>;
  if (balance === 0) return <span className="badge badge-success">All settled</span>;
  if (balance > 0) {
    return <span className="badge badge-success">You're owed {formatCurrency(balance)}</span>;
  }
  return <span className="badge badge-danger">You owe {formatCurrency(-balance)}</span>;
}
