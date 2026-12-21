import { createContext } from "react";

export type ToastKind = "success" | "error" | "info";

export interface ToastContextValue {
  /** Shows a short-lived confirmation, e.g. "Expense added". */
  success: (message: string) => void;
  /** Shows a short-lived error for actions that don't have an inline spot for one. */
  error: (message: string) => void;
  /** Something that happened elsewhere, e.g. another member's change arriving live. */
  info: (message: string) => void;
}

export const ToastContext = createContext<ToastContextValue | undefined>(undefined);
