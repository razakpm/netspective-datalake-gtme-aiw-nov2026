import { expect, test } from "@playwright/test";
import { signInAs } from "./support/session.js";

// Quickstart V21 and SC-008 (feature 013): the first home tiles show within 3 seconds, and a tile whose read is
// delayed by 10 seconds does not delay the others. This runs over the e2e stack's seeded data, not the 500-account
// load of apps/api/test-support/pipeline-load.ts (see the progress notes).
const tile = (page: import("@playwright/test").Page, name: string) =>
  page.getByRole("region", { name, exact: true });

test("the first tiles show within 3 seconds", async ({ context, page }) => {
  await signInAs(context, "operator");
  await page.goto("/", { waitUntil: "commit" });
  const started = Date.now();
  await expect(tile(page, "Next best actions")).toBeVisible({ timeout: 3_000 });
  const first = Date.now() - started;
  await expect(tile(page, "Capacity").getByRole("status", { name: "Loading" })).toHaveCount(0, {
    timeout: 3_000,
  });
  console.log(`PERF first tile ${first} ms, all loaded ${Date.now() - started} ms`);
});

test("a tile delayed by 10 seconds does not delay the others", async ({ context, page }) => {
  await signInAs(context, "operator");
  await page.route("**/api/v1/next-best-actions**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    await route.continue();
  });
  await page.goto("/", { waitUntil: "commit" });
  const started = Date.now();
  await expect(tile(page, "Capacity").getByRole("status", { name: "Loading" })).toHaveCount(0, {
    timeout: 5_000,
  });
  expect(Date.now() - started).toBeLessThan(5_000);
  await expect(
    tile(page, "Next best actions").getByRole("status", { name: "Loading" }),
  ).toHaveCount(1);
});
