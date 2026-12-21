import { createContext } from "react";

export type ToastKind = "success" | "error";

export interface ToastContextValue {
  /** Shows a short-lived confirmation, e.g. "Expense added". */
  success: (message: string) => void;
  /** Shows a short-lived error for actions that don't have an inline spot for one. */
  error: (message: string) => void;
}

export const ToastContext = createContext<ToastContextValue | undefined>(undefined);
