import type { Request, Response } from "express";
import { ipKeyGenerator, rateLimit, type Options } from "express-rate-limit";
import { TooManyRequestsError } from "../utils/AppError.js";

const MINUTE = 60_000;

export const RATE_LIMITS = {
  /** Everything under /api. Generous: flatmates often share one IP address. */
  api: { windowMs: MINUTE, limit: 600 },
  /** Wrong passwords for one account from one IP address. */
  loginPerAccount: { windowMs: 15 * MINUTE, limit: 10 },
  /** Wrong passwords from one IP address, across all accounts. */
  loginPerIp: { windowMs: 15 * MINUTE, limit: 50 },
  /** Sign-up attempts from one IP address. */
  register: { windowMs: 60 * MINUTE, limit: 20 },
  /** Reset emails for one account from one IP address. */
  forgotPerAccount: { windowMs: 60 * MINUTE, limit: 5 },
  /** Reset emails from one IP address, across all accounts. */
  forgotPerIp: { windowMs: 60 * MINUTE, limit: 20 },
  /** The public algorithm demo: no login, and the solver costs CPU. */
  algorithm: { windowMs: MINUTE, limit: 60 },
};

function describeWait(seconds: number): string {
  if (seconds < 60) return "a minute";
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? "a minute" : `${minutes} minutes`;
}

function limiter(what: string, options: Partial<Options>) {
  return rateLimit({
    standardHeaders: "draft-7",
    legacyHeaders: false,
    // The library has already set Retry-After by the time this runs. Going
    // through errorHandler keeps the usual { error: { message } } shape.
    handler: (_req, res, next) => {
      const wait = describeWait(Number(res.getHeader("Retry-After")) || 60);
      next(new TooManyRequestsError(`${what}. Please try again in ${wait}.`));
    },
    ...options,
  });
}

const clientIp = (req: Request) => ipKeyGenerator(req.ip ?? "unknown");

/** Same normalisation as the login schema and UserRepository, so " A@x.com" can't dodge the count. */
function accountKey(req: Request): string {
  const email: unknown = req.body?.email;
  // 254 is the longest valid address; the cap keeps junk keys small.
  const normalised = typeof email === "string" ? email.trim().toLowerCase().slice(0, 254) : "";
  return `${clientIp(req)}|${normalised}`;
}

/** Only wrong credentials (401) use up login attempts. */
const countOnlyWrongPasswords: Partial<Options> = {
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req: Request, res: Response) => res.statusCode !== 401,
};

const ignoreFormMistakes: Partial<Options> = {
  skipFailedRequests: true,
  requestWasSuccessful: (_req: Request, res: Response) => res.statusCode !== 400,
};

/**
 * Counts live in memory, which is right for a single process. Built per
 * app rather than at module level, so each app starts from zero.
 */
export function createRateLimiters() {
  const tooManyResets = "Too many password reset requests";
  const tooManyLogins = "Too many failed login attempts";
  return {
    api: limiter("Too many requests", RATE_LIMITS.api),
    login: [
      limiter(tooManyLogins, { ...RATE_LIMITS.loginPerIp, ...countOnlyWrongPasswords }),
      limiter(tooManyLogins, {
        ...RATE_LIMITS.loginPerAccount,
        ...countOnlyWrongPasswords,
        keyGenerator: accountKey,
      }),
    ],
    forgotPassword: [
      limiter(tooManyResets, { ...RATE_LIMITS.forgotPerIp, ...ignoreFormMistakes }),
      limiter(tooManyResets, {
        ...RATE_LIMITS.forgotPerAccount,
        ...ignoreFormMistakes,
        keyGenerator: accountKey,
      }),
    ],
    // A form mistake (400) doesn't count. "Email already registered"
    // does, since that answer reveals who has an account.
    register: limiter("Too many sign-up attempts", {
      ...RATE_LIMITS.register,
      ...ignoreFormMistakes,
    }),
    algorithm: limiter("Too many requests", RATE_LIMITS.algorithm),
  };
}
