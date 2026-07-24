import { defineConfig } from "@playwright/test";

export const E2E_ENV = {
  INSTANCE_PASSWORD: "poa-accessibility-test",
  SESSION_SECRET:
    "poa-accessibility-session-secret-that-is-long-enough-for-tests",
  ENCRYPTION_KEY:
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  SQLITE_PATH: ".tmp/poa-accessibility.sqlite",
  NEXT_DIST_DIR: ".next-a11y",
};

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "line",
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  use: {
    baseURL: "http://127.0.0.1:3100",
    channel: "chrome",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 3100",
    url: "http://127.0.0.1:3100/login",
    reuseExistingServer: false,
    env: E2E_ENV,
    timeout: 120_000,
  },
});
