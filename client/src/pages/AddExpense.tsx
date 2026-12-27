import { Link, useParams } from "react-router-dom";
import { useAsync } from "../hooks/useAsync";
import { useLastLoaded } from "../hooks/useLastLoaded";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { listMembers } from "../services/groups";
import { ExpenseForm } from "../components/ExpenseForm";
import { LoadingState } from "../components/LoadingState";
import { ErrorState } from "../components/ErrorState";

export function AddExpense() {
  const { groupId } = useParams<{ groupId: string }>();
  const { data, error, refetch } = useAsync(() => listMembers(groupId!), [groupId]);
  // New members appear in the payer/participant lists without a reload.
  useLiveRefresh(refetch, groupId);
  const loaded = useLastLoaded(data);

  if (!loaded) {
    return error ? (
      <ErrorState message={error} onRetry={refetch} />
    ) : (
      <LoadingState label="Loading group members…" />
    );
  }

  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <Link to={`/groups/${groupId}`} className="back-link">
        ← Back to group
      </Link>
      <div>
        <h1>Add an expense</h1>
        <p className="muted">Who paid, how much, and who it was for.</p>
      </div>
      <ExpenseForm groupId={groupId!} members={loaded.members} />
    </div>
  );
}
