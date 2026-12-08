import { expect, test } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/a11y.js";
import { signInAs } from "./support/session.js";

// Quickstart V6 to V8 (feature 013, US2): every evidence-dependent value has one badge, and its drill-down resolves.

test("an account page labels every evidence value and the drill-down opens and closes by keyboard", async ({
  context,
  page,
}) => {
  await signInAs(context, "operator");
  await page.goto("/accounts/acc-riverbend/workspace");
  await expect(page.getByRole("heading", { name: /Hypotheses/ })).toBeVisible();

  const badges = page.locator("[data-evidence-badge]");
  await expect(badges.first()).toBeVisible();
  for (const label of await badges.evaluateAll((els) =>
    els.map((e) => e.getAttribute("aria-label")),
  )) {
    expect(label).toMatch(/^Evidence status: (AI hypothesis|Buyer-confirmed|Observed|Unconfirmed)/);
  }

  const opener = page.getByRole("button", { name: /^Evidence status:/ }).first();
  await opener.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("group", { name: "Supporting evidence" })).toBeVisible({
    timeout: 10_000,
  });
  await expectNoSeriousViolations(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test("a value with no stored status says so rather than looking confirmed", async ({
  context,
  page,
}) => {
  await signInAs(context, "operator");
  await page.goto("/accounts/acc-summitcare/workspace");
  await expect(page.getByRole("heading", { name: /Hypotheses/ })).toBeVisible();
  await expect(page.getByLabel(/Evidence status: Buyer-confirmed/)).toHaveCount(0);
});

test("the experiments screen opens for the executive and shows no AI label on rule-derived values (no experiment is seeded, so target labels are covered by unit tests)", async ({
  context,
  page,
}) => {
  await signInAs(context, "executive");
  await page.goto("/experiments");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByLabel(/Evidence status: AI hypothesis/)).toHaveCount(0);
});
