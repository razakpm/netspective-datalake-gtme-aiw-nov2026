import { expect, test } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/a11y.js";
import { signInAs } from "./support/session.js";

// Canonical Scenario A (docs/context/04-acceptance-scenarios.md), the operator steps through the screens only
// (feature 013, T058). Where a step needs a state the browser cannot create (an approved campaign, a held
// session), the state is seeded by the e2e stack and the spec asserts what the screen shows; those steps are
// listed in the progress notes of specs/013-unified-operator-interface/tasks.md.
test("Scenario A: an HIE is imported, read, its stakeholders and evidence handled, and the work is visible", async ({
  context,
  page,
}) => {
  test.setTimeout(120_000);
  await signInAs(context, "operator");

  // 1. Import the HIE from a CSV (a trial run first, nothing saved).
  await page.goto("/accounts/import");
  const csv = Buffer.from(
    "name,type,domains\nLakeview Health Information Exchange,health_information_exchange,lakeview-hie.example\n",
  );
  await page
    .getByLabel("CSV file")
    .setInputFiles({ name: "accounts.csv", mimeType: "text/csv", buffer: csv });
  await page.getByRole("button", { name: "Trial run (nothing saved)" }).click();
  await expect(page.getByRole("region", { name: "Import result" })).toContainText("1 rows");
  await page.getByRole("button", { name: "Import accounts" }).click();
  await expect(page.getByRole("region", { name: "Import result" })).toContainText(/created: 1/);

  // 2. Open it from the accounts list and read its profile with the ICP fit.
  await page.goto("/accounts");
  await page
    .getByRole("link", { name: /Lakeview Health Information Exchange/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Profile and ICP" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hypotheses" })).toBeVisible();
  await expectNoSeriousViolations(page);

  // 3. The onboarding-friction hypothesis, with observed and inferred apart (the seeded organisation).
  await page.goto("/accounts/acc-riverbend/workspace");
  await expect(page.getByRole("heading", { name: "Hypotheses" })).toBeVisible();
  await expect(page.locator("[data-evidence-badge]").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Research summary" })).toBeVisible();

  // 4. The stakeholders workspace: record the economic-buyer evidence, then the person is listed with their status.
  await page.goto("/accounts/acc-riverbend/stakeholders");
  await page
    .getByRole("button", { name: /^Record evidence for/ })
    .first()
    .click();
  await page.getByLabel("Topic").selectOption("economic_buyer_confirmation");
  await page.getByLabel("What was seen").fill("Named as the economic buyer on the call");
  await page.getByLabel("Where (a reference)").fill("call notes, synthetic");
  await page.locator("#ev-status").selectOption("buyer_confirmed");
  await page.getByRole("button", { name: "Save evidence" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Evidence recorded." })).toBeVisible();

  // 5. The Offer recommendation sits in the account workspace with its explanation.
  await page.goto("/accounts/acc-riverbend/workspace");
  await expect(page.getByRole("region", { name: /recommendation/i }).first()).toBeVisible();

  // 6. The queue of next best actions, the approvals waiting and the analytics are one selection from home.
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Next best actions", exact: true })).toBeVisible();
  await page.goto("/analytics");
  await expect(page.getByRole("heading", { level: 1, name: "Analytics" })).toBeVisible();
});
