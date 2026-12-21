import { useContext } from "react";
import { ToastContext, type ToastContextValue } from "../context/toastContext";

const noop: ToastContextValue = { success: () => {}, error: () => {}, info: () => {} };

/** Falls back to a no-op outside a ToastProvider (e.g. in isolated component tests). */
export function useToast(): ToastContextValue {
  return useContext(ToastContext) ?? noop;
}
