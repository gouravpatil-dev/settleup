import { useContext } from "react";
import { RealtimeContext, type RealtimeContextValue } from "../context/realtimeContext";

const offline: RealtimeContextValue = { status: "off", subscribe: () => () => {} };

/** Falls back to "off" outside a RealtimeProvider (e.g. isolated component tests). */
export function useRealtime(): RealtimeContextValue {
  return useContext(RealtimeContext) ?? offline;
}
