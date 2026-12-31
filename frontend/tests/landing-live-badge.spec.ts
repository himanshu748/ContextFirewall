import { expect, test, type Page, type Route } from "@playwright/test";

async function mockHealth(page: Page, origin: string, handle: (route: Route) => void | Promise<void>) {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/health") return handle(route);
    return url.origin === origin ? route.continue() : route.abort();
  });
}

const reply = (route: Route, status: number, json: object) => route.fulfill({
  status, json, headers: { "access-control-allow-origin": "*" },
});

for (const count of [0, 4]) {
  test(`labels ${count} stored demo memories`, async ({ page, baseURL }) => {
    await mockHealth(page, baseURL!, (route) => reply(route, 200, { status: "ok", counts: { Memory: count } }));
    await page.goto("/");
    await expect(page.getByRole("status")).toHaveText(`Cognee live · ${count} stored demo memories`);
  });
}

test("distinguishes an empty demo graph from an unreadable count", async ({ page, baseURL }) => {
  let counts: Record<string, number> = { _edges: 0 };
  await mockHealth(page, baseURL!, (route) => reply(route, 200, { status: "ok", counts }));
  await page.goto("/");
  const status = page.getByRole("status");
  await expect(status).toHaveText("Cognee live · 0 stored demo memories");

  counts = {};
  await page.reload();
  await expect(status).toHaveText("Cognee live");
});

test("retries a failed health check and waits for its result", async ({ page, baseURL }) => {
  let requests = 0;
  let pending: Route | undefined;
  await mockHealth(page, baseURL!, (route) => {
    if (++requests === 1) return route.abort("failed");
    pending = route;
  });
  await page.goto("/");
  const status = page.getByRole("status");
  await expect(status).toHaveText("Backend unavailable");
  await page.getByRole("button", { name: "Retry" }).press("Enter");
  await expect(status).toHaveText("Checking backend…");
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
  await expect.poll(() => pending).toBeDefined();
  await reply(pending!, 200, { status: "ok", counts: { Memory: 9 } });
  await expect(status).toHaveText("Cognee live · 9 stored demo memories");
  expect(requests).toBe(2);
});

test("reports persistent errors and keeps retry available", async ({ page, baseURL }) => {
  let requests = 0;
  await mockHealth(page, baseURL!, (route) => {
    requests++;
    return requests === 1
      ? reply(route, 503, { detail: "Unavailable" })
      : reply(route, 200, { status: "degraded" });
  });
  await page.goto("/");
  const status = page.getByRole("status");
  const retry = page.getByRole("button", { name: "Retry" });
  await expect(status).toHaveText("Backend unavailable");
  await retry.press("Enter");
  await expect.poll(() => requests).toBe(2);
  await expect(status).toHaveText("Backend unavailable");
  await expect(retry).toBeEnabled();
});

test("offers retry when a request does not answer", async ({ page, baseURL }) => {
  await page.clock.install();
  await mockHealth(page, baseURL!, () => {});
  await page.goto("/");
  const status = page.getByRole("status");
  await expect(status).toHaveText("Checking backend…");
  await page.clock.fastForward(10_000);
  await expect(status).toHaveText("Backend unavailable");
  await expect(page.getByRole("button", { name: "Retry" })).toBeEnabled();
});
