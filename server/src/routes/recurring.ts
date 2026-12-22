import { Router, type Request } from "express";
import { RecurringExpenseService } from "../services/RecurringExpenseService.js";
import { getDb } from "../db/connection.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { groupIdParamsSchema } from "../schemas/groupSchemas.js";
import {
  createRecurringExpenseSchema,
  recurringIdParamsSchema,
  updateRecurringExpenseSchema,
} from "../schemas/expenseSchemas.js";
import { publishActivity } from "../realtime/publishActivity.js";
import type { PublicRecurringExpense } from "../types/domain.js";

// mergeParams: true so this router can read :groupId from the parent
// (groupsRouter), which also applies requireAuth before mounting this.
export const recurringRouter = Router({ mergeParams: true });

function announce(
  req: Request,
  type: "recurring.created" | "recurring.updated" | "recurring.deleted",
  recurring: PublicRecurringExpense,
  count?: number
) {
  publishActivity(req, req.params.groupId, {
    type,
    recurring: {
      id: recurring.id,
      description: recurring.description,
      amount: recurring.amount,
      ...(count ? { count } : {}),
    },
  });
}

recurringRouter.get(
  "/",
  validate(groupIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const service = new RecurringExpenseService(getDb());
    res.status(200).json({ recurring: service.list(req.params.groupId, req.user!.id) });
  })
);

recurringRouter.post(
  "/",
  validate(groupIdParamsSchema, "params"),
  validate(createRecurringExpenseSchema),
  asyncHandler(async (req, res) => {
    const service = new RecurringExpenseService(getDb());
    const { splitType, participants, ...rest } = req.body;
    const result = service.create(req.params.groupId, req.user!.id, {
      ...rest,
      split: { splitType, participants },
    });
    res.status(201).json(result);
    announce(req, "recurring.created", result.recurring, result.generated.length);
  })
);

recurringRouter.get(
  "/:recurringId",
  validate(recurringIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const service = new RecurringExpenseService(getDb());
    const recurring = service.get(req.params.groupId, req.params.recurringId, req.user!.id);
    res.status(200).json({ recurring });
  })
);

recurringRouter.patch(
  "/:recurringId",
  validate(recurringIdParamsSchema, "params"),
  validate(updateRecurringExpenseSchema),
  asyncHandler(async (req, res) => {
    const service = new RecurringExpenseService(getDb());
    const result = service.setActive(
      req.params.groupId,
      req.params.recurringId,
      req.user!.id,
      req.body.active
    );
    res.status(200).json(result);
    announce(req, "recurring.updated", result.recurring, result.generated.length);
  })
);

recurringRouter.delete(
  "/:recurringId",
  validate(recurringIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const service = new RecurringExpenseService(getDb());
    const removed = service.delete(req.params.groupId, req.params.recurringId, req.user!.id);
    res.status(204).send();
    announce(req, "recurring.deleted", removed);
  })
);
