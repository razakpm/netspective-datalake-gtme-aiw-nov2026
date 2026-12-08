import { expect, test } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/a11y.js";
import { signInAs } from "./support/session.js";

// Quickstart V1 to V5 (feature 013, US1): the home dashboard for each role over the fixed synthetic data.

const tile = (page: import("@playwright/test").Page, name: string) =>
  page.getByRole("region", { name, exact: true });

test("an operator sees the work tiles, each loaded on its own", async ({ context, page }) => {
  await signInAs(context, "operator");
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  for (const name of [
    "Next best actions",
    "Signals to review",
    "Workshops this week",
    "Capacity",
    "Overdue follow-ups",
  ]) {
    await expect(tile(page, name)).toBeVisible();
    await expect(tile(page, name).getByRole("status", { name: "Loading" })).toHaveCount(0, {
      timeout: 15_000,
    });
  }
  await expectNoSeriousViolations(page);
});

test("a tile's link goes to the screen where the work is done", async ({ context, page }) => {
  await signInAs(context, "operator");
  await page.goto("/");
  await tile(page, "Signals to review")
    .getByRole("link", { name: /view all/i })
    .click();
  await expect(page).toHaveURL(/\/signals$/);
});

test("a campaign approver sees campaign and claim approvals and no experiment tile", async ({
  context,
  page,
}) => {
  await signInAs(context, "approver");
  await page.goto("/");
  await expect(tile(page, "Campaign approvals")).toBeVisible();
  await expect(tile(page, "Claim approvals")).toBeVisible();
  await expect(tile(page, "Experiment status")).toHaveCount(0);
});

test("the read-only executive sees dashboards and no control that changes anything", async ({
  context,
  page,
}) => {
  await signInAs(context, "executive");
  await page.goto("/");
  await expect(tile(page, "Experiment status")).toBeVisible();
  await expect(
    tile(page, "Experiment status").getByRole("status", { name: "Loading" }),
  ).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator("[data-mutates]")).toHaveCount(0);
});

test("one failing read leaves the other tiles loaded", async ({ context, page }) => {
  await signInAs(context, "operator");
  await page.route("**/api/v1/signals**", (route) => route.fulfill({ status: 500, body: "{}" }));
  await page.goto("/");
  await expect(tile(page, "Signals to review").getByRole("alert")).toBeVisible();
  await expect(tile(page, "Capacity").getByRole("status", { name: "Loading" })).toHaveCount(0, {
    timeout: 15_000,
  });
  await expect(
    tile(page, "Capacity")
      .getByText(/limit not set|used/)
      .first(),
  ).toBeVisible();
});

test("a person with no right sees the no-access page and no dashboard", async ({
  context,
  page,
}) => {
  await signInAs(context, "norole");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "No access assigned" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Next best actions" })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
});

test("someone not signed in is sent to sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/signin/);
});

// Quickstart V3 (a held Offer 6 workshop six business days past the target) needs a fake clock the browser stack
// does not have; the overdue rule is covered by dashboard-queries.test.ts and the feature 008 integration test.
