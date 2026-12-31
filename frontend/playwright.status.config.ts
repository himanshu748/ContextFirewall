import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:32150";

export default defineConfig({
  testDir: "./tests",
  testMatch: "landing-live-badge.spec.ts",
  use: { baseURL, browserName: "chromium" },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 32150",
    url: baseURL,
  },
});
