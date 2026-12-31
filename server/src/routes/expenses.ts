import express, { Router } from "express";
import { ExpenseService } from "../services/ExpenseService.js";
import { getDb } from "../db/connection.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import {
  createExpenseSchema,
  expenseIdParamsSchema,
  updateExpenseSchema,
} from "../schemas/expenseSchemas.js";
import { publishActivity } from "../realtime/publishActivity.js";
import { groupIdParamsSchema } from "../schemas/groupSchemas.js";
import { ReceiptService } from "../services/ReceiptService.js";
import { MAX_RECEIPT_BYTES, receiptExtension } from "../receipts/fileType.js";
import type { PublicExpense } from "../types/domain.js";

function expenseSummary(expense: PublicExpense) {
  return {
    id: expense.id,
    description: expense.description,
    amount: expense.amount,
    currency: expense.currency,
  };
}

/** A safe download name, e.g. "receipt-dinner-at-toit.jpg". */
function receiptFilename(description: string, extension: string): string {
  const slug = description
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
  return `receipt${slug ? `-${slug}` : ""}.${extension}`;
}

// mergeParams: true so this router can read :groupId from the parent
// (groupsRouter), which also applies requireAuth before mounting this.
export const expensesRouter = Router({ mergeParams: true });

expensesRouter.post(
  "/",
  validate(groupIdParamsSchema, "params"),
  validate(createExpenseSchema),
  asyncHandler(async (req, res) => {
    const expenseService = new ExpenseService(getDb());
    const { splitType, participants, ...rest } = req.body;

    const expense = expenseService.createExpense(req.params.groupId, req.user!.id, {
      ...rest,
      split: { splitType, participants },
    });

    res.status(201).json({ expense });
    publishActivity(req, req.params.groupId, {
      type: "expense.created",
      expense: expenseSummary(expense),
    });
  })
);

expensesRouter.get(
  "/",
  validate(groupIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const expenseService = new ExpenseService(getDb());
    const expenses = expenseService.listExpensesForGroup(req.params.groupId, req.user!.id);
    res.status(200).json({ expenses });
  })
);

expensesRouter.get(
  "/:expenseId",
  validate(expenseIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const expenseService = new ExpenseService(getDb());
    const expense = expenseService.getExpense(
      req.params.groupId,
      req.params.expenseId,
      req.user!.id
    );
    res.status(200).json({ expense });
  })
);

// ---------- Phase 16: editing and deleting ----------

expensesRouter.put(
  "/:expenseId",
  validate(expenseIdParamsSchema, "params"),
  validate(updateExpenseSchema),
  asyncHandler(async (req, res) => {
    const expenseService = new ExpenseService(getDb());
    const { splitType, participants, ...rest } = req.body;
    const old = expenseService.getExpense(req.params.groupId, req.params.expenseId, req.user!.id);
    const expense = expenseService.updateExpense(
      req.params.groupId,
      req.params.expenseId,
      req.user!.id,
      { ...rest, split: { splitType, participants } }
    );
    res.status(200).json({ expense });
    publishActivity(req, req.params.groupId, {
      type: "expense.updated",
      expense: expenseSummary(expense),
      before: {
        ...(old.description !== expense.description && { description: old.description }),
        ...(old.amount !== expense.amount && { amount: old.amount }),
      },
    });
  })
);

expensesRouter.delete(
  "/:expenseId",
  validate(expenseIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const expenseService = new ExpenseService(getDb());
    const expense = expenseService.deleteExpense(
      req.params.groupId,
      req.params.expenseId,
      req.user!.id
    );
    res.status(204).send();
    publishActivity(req, req.params.groupId, {
      type: "expense.deleted",
      expense: expenseSummary(expense),
    });
  })
);

// ---------- Phase 12: receipts ----------
//
// The file is the raw request body (Content-Type: image/jpeg etc.), not
// multipart: one file per request needs no extra dependency, and the
// server decides the type from the bytes anyway.
expensesRouter.put(
  "/:expenseId/receipt",
  validate(expenseIdParamsSchema, "params"),
  express.raw({ type: () => true, limit: MAX_RECEIPT_BYTES }),
  asyncHandler(async (req, res) => {
    const receiptService = new ReceiptService(getDb());
    const expense = receiptService.upload(
      req.params.groupId,
      req.params.expenseId,
      req.user!.id,
      req.body
    );
    res.status(200).json({ expense });
    publishActivity(req, req.params.groupId, {
      type: "receipt.added",
      expense: expenseSummary(expense),
    });
  })
);

expensesRouter.get(
  "/:expenseId/receipt",
  validate(expenseIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const receiptService = new ReceiptService(getDb());
    const file = receiptService.getFile(req.params.groupId, req.params.expenseId, req.user!.id);
    const expense = new ExpenseService(getDb()).getExpense(
      req.params.groupId,
      req.params.expenseId,
      req.user!.id
    );
    const filename = receiptFilename(expense.description, receiptExtension(file.mime_type));
    res
      .status(200)
      .set({
        "Content-Type": file.mime_type,
        "Content-Length": String(file.data.length),
        "Content-Disposition": `inline; filename="${filename}"`,
        // The type was checked from the bytes on upload; never let the
        // browser guess another one.
        "X-Content-Type-Options": "nosniff",
        // Receipts are private to the group: no shared caches.
        "Cache-Control": "private, no-store",
      })
      .send(file.data);
  })
);

expensesRouter.delete(
  "/:expenseId/receipt",
  validate(expenseIdParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    const receiptService = new ReceiptService(getDb());
    const expense = receiptService.remove(req.params.groupId, req.params.expenseId, req.user!.id);
    res.status(204).send();
    publishActivity(req, req.params.groupId, {
      type: "receipt.removed",
      expense: expenseSummary(expense),
    });
  })
);
