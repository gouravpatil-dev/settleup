import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Pin the time zone so date tests mean the same thing on every machine.
// India, because the app is rupee-only and that's where its users are.
process.env.TZ = "Asia/Kolkata";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    globals: true,
  },
});
