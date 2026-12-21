import { Link } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useAsync } from "../hooks/useAsync";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { listGroupsWithMyBalance } from "../services/summary";
import { SkeletonList } from "../components/LoadingState";
import { ErrorState } from "../components/ErrorState";
import { EmptyState } from "../components/EmptyState";
import { GroupCard } from "../components/GroupCard";
import { formatCurrency } from "../utils/currency";

export function Dashboard() {
  const { user } = useAuth();
  const { data, loading, error, refetch } = useAsync(
    () => listGroupsWithMyBalance(user!.id),
    [user?.id]
  );
  useLiveRefresh(refetch);

  const firstName = user?.name.split(" ")[0] ?? "";
  const owedToMe = (data ?? []).reduce((s, g) => s + Math.max(0, g.myBalance ?? 0), 0);
  const iOwe = (data ?? []).reduce((s, g) => s + Math.max(0, -(g.myBalance ?? 0)), 0);

  return (
    <div className="page">
      <section className="hero">
        <div>
          <h1>Hi, {firstName} 👋</h1>
          <p>Here's where you stand across all your groups.</p>
        </div>
        <Link to="/groups" className="btn">
          + New group
        </Link>
      </section>

      {loading && <SkeletonList rows={2} height={90} />}
      {error && <ErrorState message={error} onRetry={refetch} />}

      {data && (
        <>
          <section className="stat-row">
            <div className="stat-card">
              <span className="stat-label">You're owed</span>
              <span className={`stat-value ${owedToMe > 0 ? "amount-positive" : ""}`}>
                {formatCurrency(owedToMe)}
              </span>
            </div>
            <div className="stat-card">
              <span className="stat-label">You owe</span>
              <span className={`stat-value ${iOwe > 0 ? "amount-negative" : ""}`}>
                {formatCurrency(iOwe)}
              </span>
            </div>
            <div className="stat-card">
              <span className="stat-label">Groups</span>
              <span className="stat-value">{data.length}</span>
            </div>
          </section>

          <section className="page">
            <div className="page-header">
              <h2>Your groups</h2>
              {data.length > 6 && <Link to="/groups">View all {data.length} →</Link>}
            </div>
            {data.length === 0 ? (
              <EmptyState icon="👥" title="You're not in any groups yet">
                <p>Create a group for a trip, a flat, or a dinner, then add expenses as you go.</p>
                <Link to="/groups" className="btn btn-primary">
                  Create your first group
                </Link>
              </EmptyState>
            ) : (
              <div className="group-grid">
                {data.slice(0, 6).map(({ group, myBalance }) => (
                  <GroupCard key={group.id} group={group} myBalance={myBalance} />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
