import { Router } from "express";
import { PaymentRuleService } from "../services/PaymentRuleService.js";
import { getDb } from "../db/connection.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { groupIdParamsSchema } from "../schemas/groupSchemas.js";
import { createPaymentRuleSchema, paymentRuleParamsSchema } from "../schemas/paymentRuleSchemas.js";
import { publishActivity } from "../realtime/publishActivity.js";
import type { PublicPaymentRule } from "../types/domain.js";

// mergeParams: true so this router can read :groupId from the parent
// (groupsRouter), which also applies requireAuth before mounting this.
export const paymentRulesRouter = Router({ mergeParams: true });

paymentRulesRouter.get(
  "/",
  validate(groupIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const service = new PaymentRuleService(getDb());
    res.status(200).json({ rules: service.listRules(req.params.groupId, req.user!.id) });
  })
);

paymentRulesRouter.post(
  "/",
  validate(groupIdParamsSchema, "params"),
  validate(createPaymentRuleSchema),
  asyncHandler(async (req, res) => {
    const service = new PaymentRuleService(getDb());
    const rule = service.addRule(req.params.groupId, req.user!.id, req.body.userIds);
    res.status(201).json({ rule });
    publishActivity(req, req.params.groupId, { type: "rule.added", rule: ruleSummary(rule) });
  })
);

paymentRulesRouter.delete(
  "/:ruleId",
  validate(paymentRuleParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const service = new PaymentRuleService(getDb());
    const removed = service.removeRule(req.params.groupId, req.user!.id, req.params.ruleId);
    res.status(204).send();
    publishActivity(req, req.params.groupId, { type: "rule.removed", rule: ruleSummary(removed) });
  })
);

function ruleSummary(rule: PublicPaymentRule): { id: string; names: [string, string] } {
  return { id: rule.id, names: [rule.people[0].name, rule.people[1].name] };
}
