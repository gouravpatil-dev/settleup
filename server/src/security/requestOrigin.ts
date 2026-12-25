import type { IncomingHttpHeaders } from "node:http";
import { env } from "../config/env.js";

/**
 * Did this request come from another website, in a visitor's browser?
 *
 * Browsers attach the session cookie by themselves, so a cookie alone
 * doesn't prove that our own app sent the request. They also set Origin
 * and Sec-Fetch-Site by themselves, and a page can't forge either.
 *
 * - Origin present: it has to be the app's own origin. "null" (sandboxed
 *   frames, some redirects) isn't.
 * - No Origin, but Sec-Fetch-Site says another site sent it: refused.
 * - Neither: not a browser (curl, a script, a test). Those have no
 *   ambient cookies for an attacker to ride on, so they're let through.
 */
export function isForeignOrigin(headers: IncomingHttpHeaders): boolean {
  if (headers.origin !== undefined) return headers.origin !== env.CLIENT_ORIGIN;
  const site = headers["sec-fetch-site"];
  return site === "cross-site" || site === "same-site";
}
