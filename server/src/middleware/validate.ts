import type { NextFunction, Request, Response } from "express";
import type { ZodType } from "zod";
import { ValidationError } from "../utils/AppError.js";

type Target = "body" | "query" | "params";

/**
 * Validates req[target] against a Zod schema and replaces it with the
 * parsed (and type-coerced) result. Throws ValidationError (400) with
 * field-level details on failure, caught by the central error handler.
 *
 * The top-level message is the first concrete issue (e.g. "Password
 * must be at least 8 characters") rather than a generic "Invalid
 * request data", so the UI can show the user something actionable
 * without having to dig through `details`.
 */
export function validate(schema: ZodType, target: Target = "body") {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req[target]);
    if (!result.success) {
      const first = result.error.issues[0];
      const message = first?.message ? first.message : "Invalid request data";
      const details: Record<string, string[]> = {};
      for (const issue of result.error.issues) {
        const key = issue.path.length > 0 ? issue.path.join(".") : "_root";
        (details[key] ??= []).push(issue.message);
      }
      next(new ValidationError(message, details));
      return;
    }
    req[target] = result.data;
    next();
  };
}
