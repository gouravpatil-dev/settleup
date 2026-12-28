import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { env } from "./config/env.js";
import { healthRouter } from "./routes/health.js";
import { authRouter } from "./routes/auth.js";
import { groupsRouter } from "./routes/groups.js";
import { invitesRouter } from "./routes/invites.js";
import { algorithmRouter } from "./routes/algorithm.js";
import { csrfProtection } from "./middleware/csrf.js";
import { createRateLimiters } from "./middleware/rateLimits.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

/**
 * Builds the Express app without starting a listener, so tests can
 * import it directly (supertest) without binding a real port.
 *
 * Rate limiting is off under NODE_ENV=test by default, because test
 * files register dozens of users from one address. The rate limit tests
 * switch it on.
 */
export function createApp({ rateLimiting = env.NODE_ENV !== "test" } = {}) {
  const app = express();
  // How many proxies to believe when working out the visitor's IP.
  app.set("trust proxy", env.TRUST_PROXY_HOPS);

  app.use(
    cors({
      origin: env.CLIENT_ORIGIN,
      credentials: true,
      // The app runs on another origin, and browsers hide this header
      // from it unless it's exposed: without it, CSV and receipt
      // downloads lose the server's filename (found in the Phase 12
      // live test: every export saved as "expenses.csv").
      exposedHeaders: ["Content-Disposition"],
    })
  );

  app.use("/api/health", healthRouter);

  // After cors(), so the app can read a 429 or 403 and show its message.
  // Before the body is parsed, so blocked requests cost next to nothing.
  const limits = rateLimiting ? createRateLimiters() : null;
  if (limits) app.use("/api", limits.api);
  app.use("/api", csrfProtection);

  app.use(express.json());
  app.use(cookieParser());

  if (limits) {
    app.post("/api/auth/login", limits.login);
    app.post("/api/auth/register", limits.register);
    app.post("/api/auth/forgot-password", limits.forgotPassword);
    app.use("/api/algorithm", limits.algorithm);
  }

  app.use("/api/auth", authRouter);
  app.use("/api/groups", groupsRouter);
  app.use("/api/invites", invitesRouter);
  app.use("/api/algorithm", algorithmRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
