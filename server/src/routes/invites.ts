import { Router } from "express";
import { GroupService } from "../services/GroupService.js";
import { getDb } from "../db/connection.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { publishActivity } from "../realtime/publishActivity.js";

export const invitesRouter = Router();

// No login needed: someone new should see what they're joining before
// they sign up. Holding the link is what grants access.
invitesRouter.get(
  "/:token",
  asyncHandler(async (req, res) => {
    const invite = new GroupService(getDb()).previewInvite(req.params.token);
    res.status(200).json({ invite });
  })
);

invitesRouter.post(
  "/:token/accept",
  requireAuth,
  asyncHandler(async (req, res) => {
    const { group, joined } = new GroupService(getDb()).acceptInvite(
      req.params.token,
      req.user!.id
    );
    res.status(200).json({ group, joined });
    if (joined) {
      publishActivity(req, group.id, {
        type: "member.joined",
        member: { userId: req.user!.id, name: req.user!.name },
      });
    }
  })
);
