import { defineConfig, devices } from "@playwright/test";
import { E2E_DATABASE_URL } from "./tests/support/database";

const PORT = 3100;

// Well-formed but fake: the tests run signed out and never reach Clerk
const clerkKey = `pk_live_${Buffer.from("clerk.example.com$").toString("base64")}`;

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/support/e2e-global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "pl-PL",
    timezoneId: "Europe/Warsaw",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: /touch\.spec/,
    },
    { name: "phone", use: { ...devices["Pixel 7"] }, testMatch: /touch\.spec/ },
    {
      name: "tablet",
      use: { ...devices["Desktop Chrome"], hasTouch: true, viewport: { width: 900, height: 500 } },
      testMatch: /touch\.spec/,
    },
  ],
  webServer: {
    command: `npm run build && npm run start -- -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: E2E_DATABASE_URL,
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: clerkKey,
      NEXT_PUBLIC_CLERK_SIGN_IN_URL: "/sign-in",
      NEXT_PUBLIC_CLERK_SIGN_UP_URL: "/sign-up",
      CLERK_SECRET_KEY: "sk_live_e2e_placeholder",
      CLERK_WEBHOOK_SECRET: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
