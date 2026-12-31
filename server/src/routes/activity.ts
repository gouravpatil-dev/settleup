import { Router } from "express";
import { z } from "zod";
import { getDb } from "../db/connection.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { validate } from "../middleware/validate.js";
import { ActivityRepository } from "../repositories/ActivityRepository.js";
import { GroupMemberRepository } from "../repositories/GroupMemberRepository.js";
import { groupIdParamsSchema } from "../schemas/groupSchemas.js";
import { requireGroupMembership } from "../utils/requireMembership.js";

export const MAX_ACTIVITY = 500;

const limitSchema = z.coerce.number().int().min(1).max(MAX_ACTIVITY).catch(50);

// mergeParams: true so this router can read :groupId from the parent
// (groupsRouter), which also applies requireAuth before mounting this.
export const activityRouter = Router({ mergeParams: true });

/** The group's latest changes, newest first. ?limit= is 50 unless given (up to 500). */
activityRouter.get(
  "/",
  validate(groupIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { groupId } = req.params;
    requireGroupMembership(new GroupMemberRepository(db), groupId, req.user!.id);

    const limit = limitSchema.parse(req.query.limit);
    // One extra row says whether there's anything older.
    const events = new ActivityRepository(db).listForGroup(groupId, limit + 1);
    res.status(200).json({ activity: events.slice(0, limit), hasMore: events.length > limit });
  })
);
