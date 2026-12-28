import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_PATH: z.string().default("./data/settleup.db"),
  CLIENT_ORIGIN: z.string().default("http://localhost:5173"),
  // How many reverse proxies sit in front of the server. Rate limits count
  // per visitor IP: too low and everyone behind the proxy shares one
  // limit, too high and a visitor can fake their IP to dodge it.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  // Recurring expenses fall due by calendar date, so the server needs to
  // know whose calendar. The app only handles rupees, so India by default.
  APP_TIMEZONE: z
    .string()
    .default("Asia/Kolkata")
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat("en-CA", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "APP_TIMEZONE must be a valid IANA time zone, e.g. Asia/Kolkata"),
  // Password reset emails go through Brevo's HTTPS API. Leave both blank
  // to run without email (see src/email/mailer.ts).
  BREVO_API_KEY: z.string().trim().default(""),
  MAIL_FROM: z.union([z.literal(""), z.string().trim().email()]).default(""),
}).refine((e) => (e.BREVO_API_KEY === "") === (e.MAIL_FROM === ""), {
  message: "Set both BREVO_API_KEY and MAIL_FROM, or neither",
  path: ["MAIL_FROM"],
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // Fail fast and loudly rather than starting with silently-wrong config.
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  throw new Error("Invalid environment configuration");
}

export const env = parsed.data;
