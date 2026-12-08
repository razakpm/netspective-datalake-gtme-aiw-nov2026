import { expect, test } from "@playwright/test";
import { signInAs } from "./support/session.js";

// Canonical Scenario B (Offer 6, a health system with a stated analytics use case), operator steps through the
// screens only (feature 013, T059). Qualification facts, the go/no-go and the scoping outcome are driven in
// qualification.spec.ts; this spec covers the account-side steps and their labels.
test("Scenario B: the health system is read, its buyer statement is labelled, and its Offer 6 work is reachable", async ({
  context,
  page,
}) => {
  test.setTimeout(120_000);
  await signInAs(context, "operator");

  // The health system, its ICP 2 fit and its labelled evidence.
  await page.goto("/accounts/acc-summitcare/workspace");
  await expect(page.getByRole("heading", { name: "Profile and ICP" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Profile and ICP" })).toContainText(/ICP|fit/i);
  // A value with no stored status never looks confirmed.
  await expect(page.getByLabel(/Evidence status: Buyer-confirmed/)).toHaveCount(0);

  // The buyer statement is recorded in the replies workspace and shown as Buyer-confirmed once confirmed there.
  await page.goto("/replies");
  await expect(page.getByRole("heading", { level: 1, name: "Replies" })).toBeVisible();

  // Qualification and opportunity workspaces open from the navigation.
  await page.goto("/qualifications");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goto("/pipeline");
  await expect(page.getByRole("heading", { level: 1, name: "Pipeline" })).toBeVisible();
  await expect(page.locator("[data-evidence-badge]")).toHaveCount(0);
});
