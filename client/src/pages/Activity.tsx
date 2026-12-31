import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAsync } from "../hooks/useAsync";
import { useAuth } from "../hooks/useAuth";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { getGroup, listActivity } from "../services/groups";
import { Avatar } from "../components/Avatar";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { LoadingState } from "../components/LoadingState";
import { describeActivity, describeChange } from "../utils/activity";
import { formatTime, formatTimestampDate } from "../utils/date";
import type { GroupActivityEvent } from "../types";

const PAGE_SIZE = 50;
/** The most the server sends. */
const MAX_SHOWN = 500;

/** Splits a newest-first list wherever the (local) day changes. */
function byDay(events: GroupActivityEvent[]): Array<{ day: string; events: GroupActivityEvent[] }> {
  const days: Array<{ day: string; events: GroupActivityEvent[] }> = [];
  for (const event of events) {
    const day = formatTimestampDate(event.at);
    if (days.at(-1)?.day !== day) days.push({ day, events: [] });
    days.at(-1)!.events.push(event);
  }
  return days;
}

/** Who changed what in a group, newest first. */
export function Activity() {
  const { groupId } = useParams<{ groupId: string }>();
  const { user } = useAuth();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const { data, loading, refreshing, error, refetch } = useAsync(async () => {
    const [{ group }, activity] = await Promise.all([getGroup(groupId!), listActivity(groupId!, limit)]);
    return { group, ...activity };
  }, [groupId]);
  useLiveRefresh(refetch, groupId);
  // Not a useAsync dependency: that would blank the list while more loads.
  useEffect(() => {
    if (limit > PAGE_SIZE) void refetch();
  }, [limit, refetch]);

  if (loading) return <LoadingState label="Loading activity…" />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;
  if (!data) return null;

  const { group, activity, hasMore } = data;

  return (
    <div className="page" style={{ maxWidth: 720 }}>
      <Link to={`/groups/${groupId}`} className="back-link">
        ← {group.name}
      </Link>
      <div className="page-header">
        <div>
          <h1>Activity</h1>
          <p className="muted">Who changed what in {group.name}.</p>
        </div>
      </div>

      {activity.length === 0 ? (
        <EmptyState icon="🕓" title="Nothing here yet">
          <p>New expenses, edits, payments and member changes will show up here.</p>
        </EmptyState>
      ) : (
        byDay(activity).map(({ day, events }) => (
          <section key={day} className="card">
            <h2>{day}</h2>
            <ul className="list">
              {events.map((event) => {
                const change = describeChange(event);
                return (
                  <li key={event.id} className="list-item">
                    <Avatar name={event.actor.name} seed={event.actor.id} size="sm" />
                    <span className="list-item-main">
                      <span className="activity-text">
                        {describeActivity(event, user?.id, { onGroupPage: true })}
                      </span>
                      {change && <span className="list-item-sub">{change}</span>}
                    </span>
                    <time className="list-item-end small muted" dateTime={event.at}>
                      {formatTime(event.at)}
                    </time>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      {hasMore &&
        (limit < MAX_SHOWN ? (
          <button
            type="button"
            onClick={() => setLimit((n) => Math.min(n + PAGE_SIZE, MAX_SHOWN))}
            disabled={refreshing}
          >
            {refreshing ? "Loading…" : "Show older"}
          </button>
        ) : (
          <p className="small muted">Showing the latest {MAX_SHOWN} changes.</p>
        ))}
    </div>
  );
}
