import type { RecurringFrequency } from "../types";

/** "Every week", "Every 2 weeks", "Every month", "Every 3 months", "Every year". */
export function describeFrequency(frequency: RecurringFrequency, interval: number): string {
  const unit = frequency === "weekly" ? "week" : frequency === "monthly" ? "month" : "year";
  return interval === 1 ? `Every ${unit}` : `Every ${interval} ${unit}s`;
}

/** The choices offered on the Add expense form. */
export const REPEAT_OPTIONS: Array<{
  value: string;
  label: string;
  frequency: RecurringFrequency | null;
  interval: number;
}> = [
  { value: "none", label: "Doesn't repeat", frequency: null, interval: 1 },
  { value: "weekly", label: "Every week", frequency: "weekly", interval: 1 },
  { value: "biweekly", label: "Every 2 weeks", frequency: "weekly", interval: 2 },
  { value: "monthly", label: "Every month", frequency: "monthly", interval: 1 },
  { value: "quarterly", label: "Every 3 months", frequency: "monthly", interval: 3 },
  { value: "yearly", label: "Every year", frequency: "yearly", interval: 1 },
];
