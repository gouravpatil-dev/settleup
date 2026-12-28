import { env } from "../config/env.js";

export interface Email {
  to: { email: string; name: string };
  subject: string;
  text: string;
}

/**
 * email: really sent. log: printed in the server's terminal, so the flow
 * works on a laptop without an email account. off: production without
 * email, where a reset link in the logs would be a way into the account.
 */
export type Delivery = "email" | "log" | "off";

const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

/**
 * Brevo's HTTPS API rather than SMTP, because Render's free plan blocks
 * the SMTP ports.
 */
export const mailer = {
  delivery(): Delivery {
    if (env.BREVO_API_KEY) return "email";
    return env.NODE_ENV === "production" ? "off" : "log";
  },

  async send(email: Email): Promise<void> {
    const delivery = mailer.delivery();
    if (delivery === "off") throw new Error("Email isn't set up");
    if (delivery === "log") {
      console.log(`\n--- Email to ${email.to.email}: ${email.subject} ---\n${email.text}\n---\n`);
      return;
    }

    const res = await fetch(BREVO_URL, {
      method: "POST",
      headers: {
        "api-key": env.BREVO_API_KEY,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: "SettleUp", email: env.MAIL_FROM },
        to: [email.to],
        subject: email.subject,
        textContent: email.text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Brevo answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  },
};
