import { useState } from "react";

/**
 * The most recent data that loaded, kept through a failed background
 * refresh. Forms use it so a network blip while someone is typing
 * doesn't replace the form (and what they typed) with an error page.
 */
export function useLastLoaded<T>(data: T | null): T | null {
  const [last, setLast] = useState(data);
  if (data !== null && data !== last) setLast(data);
  return data ?? last;
}
