import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";

import { PORT } from "./e2e/serve.ts";

const config: PlaywrightTestConfig = defineConfig({
  testDir: "e2e",
  // The tests edit one project's files and accept its snapshots: one at a time, in order.
  workers: 1,
  fullyParallel: false,
  forbidOnly: process.env["CI"] !== undefined,
  reporter: process.env["CI"] === undefined ? "list" : [["list"], ["github"]],
  use: {
    baseURL: `http://localhost:${PORT}/`,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node e2e/serve.ts",
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
    stdout: "pipe",
  },
});

export default config;
