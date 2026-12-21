import type { NextFunction, Request, Response } from "express";
import { AppError } from "../utils/AppError.js";
import { env } from "../config/env.js";

/**
 * Catches errors from any route/middleware (via Express's next(err) or
 * an async wrapper). Known AppErrors return their intended status code
 * and message. Anything else is logged server-side and returned as a
 * generic 500 so internal details never leak to the client.
 */
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  // express.json() rejects a malformed body with a SyntaxError carrying
  // status 400 / type "entity.parse.failed". That's the client's
  // mistake, not ours, so answer 400 instead of a misleading 500.
  if (isBodyParseError(err)) {
    res.status(400).json({ error: { message: "Request body is not valid JSON" } });
    return;
  }

  // express.raw() / express.json() reject an oversized body before any
  // route code runs. Say so plainly instead of a generic 500.
  if (isBodyTooLargeError(err)) {
    res.status(413).json({ error: { message: "That file or request is too large" } });
    return;
  }

  // Unexpected error — log full detail server-side, never expose it.
  console.error("Unhandled error:", err);

  res.status(500).json({
    error: {
      message: "Internal server error",
      ...(env.NODE_ENV === "development" && err instanceof Error
        ? { debug: err.message }
        : {}),
    },
  });
}

function isBodyParseError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { type?: unknown }).type === "entity.parse.failed"
  );
}

function isBodyTooLargeError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { type?: unknown }).type === "entity.too.large"
  );
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: { message: `Route not found: ${req.method} ${req.path}` },
  });
}

/**
 * Wraps an async route handler so thrown errors / rejected promises
 * reach errorHandler via next(), instead of crashing the process.
 */
export function asyncHandler<T extends (...args: any[]) => Promise<any>>(fn: T) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
