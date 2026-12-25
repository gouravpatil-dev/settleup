import { z } from "zod";

export const createPaymentRuleSchema = z
  .object({
    userIds: z.tuple([z.string().uuid("Invalid user id"), z.string().uuid("Invalid user id")], {
      error: "Pick two people",
    }),
  })
  .refine((data) => data.userIds[0] !== data.userIds[1], {
    message: "Pick two different people",
    path: ["userIds"],
  });

export const paymentRuleParamsSchema = z.object({
  groupId: z.string().uuid("Invalid group id"),
  ruleId: z.string().uuid("Invalid rule id"),
});
