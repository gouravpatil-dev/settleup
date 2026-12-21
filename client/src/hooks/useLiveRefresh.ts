import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "./useAuth";
import { useRealtime } from "./useRealtime";
import { lostAccess } from "../utils/activity";

/** Bursts of events (e.g. a script adding five expenses) cause one refetch. */
export const LIVE_REFRESH_DEBOUNCE_MS = 300;

/**
 * Keeps a page in step with changes other people make.
 *
 * - With a groupId: refetches when that group changes, and if you lose
 *   access (the group is deleted or you're removed) sends you to the
 *   group list instead of leaving you on a page that will now 404.
 * - Without one (dashboard, group list): refetches on any change in
 *   any of your groups, since every card shows a balance.
 *
 * Also refetches after a dropped connection comes back, because events
 * sent while offline are not replayed.
 */
export function useLiveRefresh(refetch: () => unknown, groupId?: string) {
  const { subscribe } = useRealtime();
  const { user } = useAuth();
  const navigate = useNavigate();
  const refetchRef = useRef(refetch);
  useEffect(() => {
    refetchRef.current = refetch;
  }, [refetch]);
  const userId = user?.id;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refetchRef.current(), LIVE_REFRESH_DEBOUNCE_MS);
    };

    const unsubscribe = subscribe((signal) => {
      if (signal.kind === "resync") {
        schedule();
        return;
      }
      const { event } = signal;
      if (groupId && event.groupId !== groupId) return;
      if (groupId && lostAccess(event, userId)) {
        clearTimeout(timer);
        navigate("/groups", { replace: true });
        return;
      }
      schedule();
    });

    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [subscribe, groupId, userId, navigate]);
}
