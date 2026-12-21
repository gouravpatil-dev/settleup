import { useCallback, useEffect, useRef, useState } from "react";

interface AsyncState<T> {
  data: T | null;
  /** True only while there's nothing to show yet (first load, or after an error). */
  loading: boolean;
  /** True while re-fetching in the background with the previous data still on screen. */
  refreshing: boolean;
  error: string | null;
}

/**
 * Runs an async fetcher on mount (and whenever deps change), exposing
 * a consistent {data, loading, refreshing, error} shape so every page
 * handles these states the same way.
 *
 * refetch() keeps the current data on screen while it reloads. Before,
 * every refetch flipped the whole page back to a spinner, so adding a
 * member or recording a payment made the page flash empty and lose
 * scroll position.
 */
export function useAsync<T>(fetcher: () => Promise<T>, deps: unknown[] = []) {
  const [state, setState] = useState<AsyncState<T>>({
    data: null,
    loading: true,
    refreshing: false,
    error: null,
  });

  // Only the latest request is allowed to update state, so a slow
  // earlier response can never overwrite a newer one.
  const requestId = useRef(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const run = useCallback(async () => {
    const id = ++requestId.current;
    setState((s) => ({
      ...s,
      loading: s.data === null,
      refreshing: s.data !== null,
      error: null,
    }));

    try {
      const data = await fetcherRef.current();
      if (id === requestId.current) {
        setState({ data, loading: false, refreshing: false, error: null });
      }
    } catch (err: unknown) {
      if (id === requestId.current) {
        const message = err instanceof Error ? err.message : "Something went wrong";
        setState({ data: null, loading: false, refreshing: false, error: message });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    // Reset when the deps change (e.g. navigating between groups) so the
    // previous group's data is never shown under the new group's URL.
    setState({ data: null, loading: true, refreshing: false, error: null });
    void run();
    const ids = requestId;
    return () => {
      // Invalidate any in-flight request so it can't write stale data.
      ids.current++;
    };
  }, [run]);

  return { ...state, refetch: run };
}
