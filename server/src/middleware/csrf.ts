import type { NextFunction, Request, Response } from "express";
import { ForbiddenError } from "../utils/AppError.js";
import { isForeignOrigin } from "../security/requestOrigin.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF protection: refuses any state-changing request that another
 * website sent from a visitor's browser. Covers login and register too,
 * so nobody can be quietly signed in to someone else's account.
 */
export function csrfProtection(req: Request, _res: Response, next: NextFunction): void {
  if (!SAFE_METHODS.has(req.method) && isForeignOrigin(req.headers)) {
    next(new ForbiddenError("This request didn't come from the SettleUp app, so it was blocked"));
    return;
  }
  next();
}
