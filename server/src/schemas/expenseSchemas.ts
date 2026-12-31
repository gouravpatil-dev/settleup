import { z } from "zod";

/** The only currency the app adds up. Balances never convert, so any other would be counted as rupees. */
export const CURRENCY = "INR";

/** True for a real calendar day: rejects 2026-02-30, 2026-13-01 and the like. */
function isCalendarDate(value: string): boolean {
  const [y, m, d] = value.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export const dateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be in YYYY-MM-DD format")
  .refine(isCalendarDate, "That date doesn't exist");

const baseExpenseFields = {
  description: z.string().trim().min(1, "Description is required").max(200),
  amount: z.number().int().positive("Amount must be a positive integer (minor currency units)"),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .refine((c) => c === CURRENCY, "Only rupees (INR) are supported")
    .optional()
    .default(CURRENCY),
  paidBy: z.string().uuid("paidBy must be a valid user id"),
  date: dateField,
  category: z.string().trim().max(50).optional(),
  notes: z.string().trim().max(1000).optional(),
};

const equalParticipant = z.object({ userId: z.string().uuid() });
const exactParticipant = z.object({
  userId: z.string().uuid(),
  amount: z.number().int().min(0),
});
const percentageParticipant = z.object({
  userId: z.string().uuid(),
  percentage: z.number().positive().max(100),
});
const sharesParticipant = z.object({
  userId: z.string().uuid(),
  shares: z.number().int().positive(),
});

/**
 * The four split shapes, each combined with `fields`. Shared by a
 * one-off expense and a recurring one, so the split rules can't drift
 * apart.
 */
function withSplit<T extends z.ZodRawShape>(fields: T) {
  return z.discriminatedUnion("splitType", [
    z.object({ splitType: z.literal("equal"), participants: z.array(equalParticipant).min(1), ...fields }),
    z.object({ splitType: z.literal("exact"), participants: z.array(exactParticipant).min(1), ...fields }),
    z.object({
      splitType: z.literal("percentage"),
      participants: z.array(percentageParticipant).min(1),
      ...fields,
    }),
    z.object({ splitType: z.literal("shares"), participants: z.array(sharesParticipant).min(1), ...fields }),
  ]);
}

export const createExpenseSchema = withSplit({ ...baseExpenseFields, date: dateField });

/** Editing replaces the whole expense. Leaving the currency out keeps the current one. */
export const updateExpenseSchema = withSplit({
  ...baseExpenseFields,
  // The service checks it: an old expense may keep a currency new ones can't have.
  currency: z.string().trim().toUpperCase().length(3).optional(),
});

const { date: _date, ...recurringBaseFields } = baseExpenseFields;

export const createRecurringExpenseSchema = withSplit({
  ...recurringBaseFields,
  frequency: z.enum(["weekly", "monthly", "yearly"], {
    error: "frequency must be weekly, monthly or yearly",
  }),
  interval: z.number().int().min(1).max(12).optional().default(1),
  startDate: dateField,
  endDate: dateField.optional(),
}).refine((v) => !v.endDate || v.endDate >= v.startDate, {
  message: "The end date can't be before the start date",
  path: ["endDate"],
});

export const updateRecurringExpenseSchema = z.object({
  active: z.boolean({ error: "active must be true or false" }),
});

export const recurringIdParamsSchema = z.object({
  groupId: z.string().uuid("Invalid group id"),
  recurringId: z.string().uuid("Invalid recurring expense id"),
});

export const expenseIdParamsSchema = z.object({
  groupId: z.string().uuid("Invalid group id"),
  expenseId: z.string().uuid("Invalid expense id"),
});
