import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page, baseURL }) => {
  await page.route("**/*", (route) =>
    route.request().url().startsWith(`${baseURL}/`) ? route.continue() : route.abort()
  );
});

const checks = (page: Page) => page.locator("#checks > .reveal").first();

async function holdRevealTimeout(page: Page) {
  await page.addInitScript(() => {
    const delayed = new Map<number, () => void>();
    const setTimeout = window.setTimeout.bind(window);
    const clearTimeout = window.clearTimeout.bind(window);
    Object.defineProperty(window, "setTimeout", {
      value: (handler: TimerHandler, delay?: number, ...args: unknown[]) => {
        if (delay !== 900 || typeof handler !== "function") return setTimeout(handler, delay, ...args);
        const id = setTimeout(handler, 60_000, ...args);
        delayed.set(id, () => handler(...args));
        return id;
      },
    });
    Object.defineProperty(window, "clearTimeout", {
      value: (id?: number) => {
        delayed.delete(id ?? 0);
        clearTimeout(id);
      },
    });
    window.addEventListener("release-reveal-timeouts", () => {
      for (const callback of delayed.values()) callback();
    });
  });
}

test.describe("with scripts disabled", () => {
  test.use({ javaScriptEnabled: false });

  test("renders the landing content at full opacity", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "One endpoint. Any agent." })).toBeVisible();
    await expect(checks(page)).toHaveCSS("opacity", "1");
    for (const section of await page.locator("section .reveal").all()) {
      await expect(section).toHaveCSS("opacity", "1");
    }
  });
});

test("reveals an off-screen section as it scrolls into view", async ({ page }) => {
  // Keep the safety timer from winning the race with the real observer.
  await holdRevealTimeout(page);
  await page.goto("/");
  const section = checks(page);
  await expect(section).toHaveCSS("opacity", "0");
  await section.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  await expect(section).toHaveClass(/\breveal-in\b/);
  await expect(section).toHaveCSS("opacity", "1");
});

test("keeps content visible with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(checks(page)).toHaveCSS("opacity", "1");
  await expect(checks(page)).toHaveCSS("transition-duration", "0s");
});

test("keeps content visible when IntersectionObserver is unavailable", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "IntersectionObserver", { value: undefined }));
  await page.goto("/");
  await expect(checks(page)).toHaveCSS("opacity", "1");
  await expect(checks(page)).toHaveCSS("transform", "none");
});

test("reveals content even if the observer never reports an intersection", async ({ page }) => {
  await page.addInitScript(() => {
    IntersectionObserver.prototype.observe = () => {};
  });
  await holdRevealTimeout(page);
  await page.goto("/");
  const section = checks(page);
  await expect(section).toHaveCSS("opacity", "0");
  await page.evaluate(() => window.dispatchEvent(new Event("release-reveal-timeouts")));
  await expect(section).toHaveClass(/\breveal-in\b/);
  await expect(section).toHaveCSS("opacity", "1");
});
