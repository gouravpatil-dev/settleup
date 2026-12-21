import { Router } from "express";
import { AnalyticsService } from "../services/AnalyticsService.js";
import { getDb } from "../db/connection.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { groupIdParamsSchema } from "../schemas/groupSchemas.js";

// mergeParams: true so this router can read :groupId from the parent
// (groupsRouter), which also applies requireAuth before mounting this.
export const analyticsRouter = Router({ mergeParams: true });

analyticsRouter.get(
  "/",
  validate(groupIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const analyticsService = new AnalyticsService(getDb());
    const analytics = analyticsService.getGroupAnalytics(req.params.groupId, req.user!.id);
    res.status(200).json({ analytics });
  }),
);
