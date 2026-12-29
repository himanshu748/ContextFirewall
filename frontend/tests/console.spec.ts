import { expect, test } from "@playwright/test";

// Run after npm run build with npx playwright test -c playwright.console.config.ts
for (const width of [320, 390, 768, 1440]) {
  test(`audit, inspect and recover at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 900 });
    let failed = false;
    await page.route("**/*", async (route) => {
      const request = route.request();
      if (request.url().startsWith(`${baseURL}/`)) return route.continue();
      const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
      const path = new URL(request.url()).pathname;
      if (request.method() === "OPTIONS") return route.fulfill({ headers });
      if (path === "/health") {
        return route.fulfill({ headers, json: { status: "ok", counts: { Memory: 0 }, profile: {} } });
      }
      if (path !== "/pack") return route.abort();
      const { query } = request.postDataJSON();
      if (query === "Retry example" && !failed) {
        failed = true;
        return route.fulfill({ headers, status: 500, body: "Fixture unavailable" });
      }
      const memory = {
        memory_id: "m1", kind: "rule", text: "Build the docs.", trust_score: 0.9,
        passed: true, evidence_event_ids: ["e1"], checks: [],
      };
      return route.fulfill({
        headers,
        json: {
          query, pack_markdown: "- Build the docs.", included: ["m1"], excluded: [],
          recall_answer: "Build the docs.",
          audit: { query, passed_count: 1, blocked_count: 0, candidates: [memory] },
        },
      });
    });

    await page.goto("/app");
    const task = page.getByLabel("Agent task");
    await task.fill("Prepare release notes");
    await task.press("Enter");
    const copy = page.getByRole("button", { name: "Copy pack" });
    await expect(copy).toBeEnabled();
    const details = page.getByRole("button", { name: /Details for/ });
    const filters = page.getByRole("group", { name: "Filter memories" });
    await filters.getByRole("button", { name: "Blocked 0" }).click();
    await expect(details).toHaveCount(0);
    await expect(copy).toBeEnabled();
    await page.getByRole("button", { name: "Show all" }).click();
    await expect(filters.getByRole("button", { name: "All 1" })).toHaveAttribute("aria-pressed", "true");
    await details.press("Enter");
    await expect(page.getByRole("dialog", { name: "Memory details" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(details).toBeFocused();

    await task.fill("Retry example");
    await expect(page.getByText("Prepare release notes", { exact: false }).last()).toBeVisible();
    await task.press("Enter");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Retry example");
    await expect(copy).toHaveCount(0);
    await page.getByRole("button", { name: "Retry audit" }).click();
    await expect(copy).toBeEnabled();
    await expect(page.getByRole("status")).toContainText("Retry example");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
