import { Router } from "express";
import { GroupService } from "../services/GroupService.js";
import { getDb } from "../db/connection.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { expensesRouter } from "./expenses.js";
import { balancesRouter } from "./balances.js";
import { settlementsRouter } from "./settlements.js";
import { analyticsRouter } from "./analytics.js";
import { recurringRouter } from "./recurring.js";
import { exportsRouter } from "./exports.js";
import { activityRouter } from "./activity.js";
import { paymentRulesRouter } from "./paymentRules.js";
import { runDueRecurringExpenses } from "../recurring/runDue.js";
import { publishActivity } from "../realtime/publishActivity.js";
import {
  createGroupSchema,
  renameGroupSchema,
  addMemberSchema,
  groupIdParamsSchema,
  groupMemberParamsSchema,
} from "../schemas/groupSchemas.js";

export const groupsRouter = Router();

// Every route below requires a valid session.
groupsRouter.use(requireAuth);

// Phase 12: before anything reads a group, create any recurring
// expenses that have fallen due, so every page and total is current
// even if the hourly job hasn't run (e.g. the host was asleep).
// Cheap: one indexed query when nothing is due.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
groupsRouter.use("/:groupId", (req, _res, next) => {
  if (UUID.test(req.params.groupId)) runDueRecurringExpenses(getDb(), req.params.groupId);
  next();
});

groupsRouter.use("/:groupId/expenses", expensesRouter);
groupsRouter.use("/:groupId/balances", balancesRouter);
groupsRouter.use("/:groupId/settlements", settlementsRouter);
groupsRouter.use("/:groupId/analytics", analyticsRouter);
groupsRouter.use("/:groupId/recurring", recurringRouter);
groupsRouter.use("/:groupId/export", exportsRouter);
groupsRouter.use("/:groupId/payment-rules", paymentRulesRouter);
groupsRouter.use("/:groupId/activity", activityRouter);

groupsRouter.post(
  "/",
  validate(createGroupSchema),
  asyncHandler(async (req, res) => {
    const groupService = new GroupService(getDb());
    const group = groupService.createGroup({ name: req.body.name, ownerId: req.user!.id });
    res.status(201).json({ group });
  })
);

groupsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const groupService = new GroupService(getDb());
    const groups = groupService.listGroupsForUser(req.user!.id);
    res.status(200).json({ groups });
  })
);

groupsRouter.get(
  "/:groupId",
  validate(groupIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const groupService = new GroupService(getDb());
    const group = groupService.getGroupForMember(req.params.groupId, req.user!.id);
    res.status(200).json({ group });
  })
);

groupsRouter.patch(
  "/:groupId",
  validate(groupIdParamsSchema, "params"),
  validate(renameGroupSchema),
  asyncHandler(async (req, res) => {
    const groupService = new GroupService(getDb());
    const before = groupService.getGroupForMember(req.params.groupId, req.user!.id);
    const group = groupService.renameGroup(req.params.groupId, req.user!.id, req.body.name);
    res.status(200).json({ group });
    if (group.name === before.name) return;
    publishActivity(req, group.id, {
      type: "group.renamed",
      groupName: group.name,
      previousName: before.name,
    });
  })
);

groupsRouter.delete(
  "/:groupId",
  validate(groupIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const groupService = new GroupService(getDb());
    const { groupId } = req.params;
    // Captured first: once the group is gone there are no members left
    // to look up, but they all still need to hear that it was deleted.
    const group = groupService.getGroupForMember(groupId, req.user!.id);
    const memberIds = groupService.listMembers(groupId, req.user!.id).map((m) => m.userId);
    groupService.deleteGroup(groupId, req.user!.id);
    res.status(204).send();
    publishActivity(req, groupId, { type: "group.deleted", groupName: group.name }, memberIds);
  })
);

groupsRouter.get(
  "/:groupId/members",
  validate(groupIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const groupService = new GroupService(getDb());
    const members = groupService.listMembers(req.params.groupId, req.user!.id);
    res.status(200).json({ members });
  })
);

groupsRouter.post(
  "/:groupId/members",
  validate(groupIdParamsSchema, "params"),
  validate(addMemberSchema),
  asyncHandler(async (req, res) => {
    const groupService = new GroupService(getDb());
    const member = groupService.addMember(req.params.groupId, req.user!.id, req.body.email);
    res.status(201).json({ member });
    publishActivity(req, req.params.groupId, {
      type: "member.added",
      member: { userId: member.userId, name: member.name },
    });
  })
);

groupsRouter.get(
  "/:groupId/invite",
  validate(groupIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const invite = new GroupService(getDb()).getInvite(req.params.groupId, req.user!.id);
    res.status(200).json({ invite });
  })
);

groupsRouter.post(
  "/:groupId/invite",
  validate(groupIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const invite = new GroupService(getDb()).createInvite(req.params.groupId, req.user!.id);
    res.status(201).json({ invite });
  })
);

groupsRouter.delete(
  "/:groupId/invite",
  validate(groupIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    new GroupService(getDb()).deleteInvite(req.params.groupId, req.user!.id);
    res.status(204).send();
  })
);

// Removes someone (owner only), or leaves the group when it's your own id.
groupsRouter.delete(
  "/:groupId/members/:userId",
  validate(groupMemberParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const groupService = new GroupService(getDb());
    const { groupId, userId } = req.params;
    const removed = groupService
      .listMembers(groupId, req.user!.id)
      .find((m) => m.userId === userId);
    groupService.removeMember(groupId, req.user!.id, userId);
    res.status(204).send();
    const left = userId === req.user!.id;
    // The removed person is no longer a member, so name them explicitly:
    // their open tabs need to know they've lost access.
    publishActivity(
      req,
      groupId,
      { type: left ? "member.left" : "member.removed", member: { userId, name: removed?.name ?? "A member" } },
      [userId]
    );
  })
);
