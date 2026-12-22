import { Router, type Response } from "express";
import { ExportService, type CsvFile } from "../services/ExportService.js";
import { getDb } from "../db/connection.js";
import { env } from "../config/env.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { groupIdParamsSchema } from "../schemas/groupSchemas.js";
import { todayInTimeZone } from "../recurring/schedule.js";

// mergeParams: true so this router can read :groupId from the parent
// (groupsRouter), which also applies requireAuth before mounting this.
export const exportsRouter = Router({ mergeParams: true });

function sendCsv(res: Response, file: CsvFile): void {
  res
    .status(200)
    .set({
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${file.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    })
    .send(file.content);
}

exportsRouter.get(
  "/expenses.csv",
  validate(groupIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const service = new ExportService(getDb());
    sendCsv(
      res,
      service.expensesCsv(req.params.groupId, req.user!.id, todayInTimeZone(env.APP_TIMEZONE))
    );
  })
);

exportsRouter.get(
  "/settlements.csv",
  validate(groupIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const service = new ExportService(getDb());
    sendCsv(
      res,
      service.settlementsCsv(req.params.groupId, req.user!.id, todayInTimeZone(env.APP_TIMEZONE))
    );
  })
);
