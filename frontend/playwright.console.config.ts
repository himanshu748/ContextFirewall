import { defineConfig } from "@playwright/test";
import config from "./playwright.config";

export default defineConfig({
  ...config,
  testMatch: "console.spec.ts",
  use: { ...config.use, reducedMotion: "reduce" },
});
