import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:32147";

export default defineConfig({
  testDir: "./tests",
  testMatch: "landing-reveal.spec.ts",
  use: { baseURL, browserName: "chromium", viewport: { width: 1000, height: 650 } },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 32147",
    url: baseURL,
  },
});
