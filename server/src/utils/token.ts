import { randomBytes } from "node:crypto";

/** 256 random bits, safe to put in a URL: far too many to guess. */
export function randomToken(): string {
  return randomBytes(32).toString("base64url");
}
