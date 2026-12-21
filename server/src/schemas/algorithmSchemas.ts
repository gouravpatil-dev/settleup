import { z } from "zod";

export const optimizeBalancesSchema = z
  .object({
    balances: z
      .array(
        z.object({
          id: z.string().trim().min(1, "Each person needs a name/id").max(20),
          balance: z
            .number("Each balance must be a number")
            .int("Balances must be whole numbers")
            .min(-10_000_000, "Balances must be between -1,00,00,000 and 1,00,00,000")
            .max(10_000_000, "Balances must be between -1,00,00,000 and 1,00,00,000"),
        })
      )
      .min(2, "Enter at least two people")
      .max(30, "At most 30 people for this demo"),
  })
  .refine(
    (data) => {
      const ids = data.balances.map((b) => b.id);
      return new Set(ids).size === ids.length;
    },
    { message: "Each person needs a unique name/id", path: ["balances"] }
  );
