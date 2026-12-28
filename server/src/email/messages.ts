import { env } from "../config/env.js";
import type { Email } from "./mailer.js";

export function passwordResetEmail(reset: { token: string; email: string; name: string }): Email {
  // Built from CLIENT_ORIGIN, never from the request's Host header, which
  // the person asking controls. After the #, so the token isn't sent to
  // any server (or into its logs) when the page loads.
  const link = `${env.CLIENT_ORIGIN.replace(/\/$/, "")}/reset-password#token=${reset.token}`;
  return {
    to: { email: reset.email, name: reset.name },
    subject: "Reset your SettleUp password",
    text: `Hi ${reset.name},

Use this link to choose a new password:
${link}

It works once, for the next hour. If you didn't ask for this, ignore this email and your password stays the same.`,
  };
}
