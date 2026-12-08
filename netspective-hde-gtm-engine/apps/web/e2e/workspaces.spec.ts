import { expect, test } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/a11y.js";
import { signInAs } from "./support/session.js";

// Quickstart V9 and V10 (feature 013, US3): from one account every workspace is within two selections, and a
// task completes in a workspace without leaving the interface.

const WORKSPACE_LINKS: Array<[string, RegExp]> = [
  ["Accounts", /\/accounts$/],
  ["Signals", /\/signals$/],
  ["Offers", /\/offers$/],
  ["Workshops", /\/workshops$/],
  ["Stakeholders", /\/stakeholders$/],
  ["Content", /\/content$/],
  ["Qualification", /\/qualifications$/],
  ["Analytics", /\/analytics$/],
];

test("every workspace is one selection from an account page through the navigation", async ({
  context,
  page,
}) => {
  await signInAs(context, "administrator");
  for (const [name, url] of WORKSPACE_LINKS) {
    await page.goto("/accounts/acc-riverbend/workspace");
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name, exact: true })
      .click();
    await expect(page).toHaveURL(url);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
});

test("the account page links to its stakeholders, and a role is confirmed in that workspace", async ({
  context,
  page,
}) => {
  await signInAs(context, "operator");
  await page.goto("/accounts/acc-riverbend/workspace");
  await page
    .getByRole("navigation", { name: "Related to this account" })
    .getByRole("link", { name: "Stakeholders" })
    .click();
  await expect(page).toHaveURL(/\/accounts\/acc-riverbend\/stakeholders$/);
  const confirm = page.getByRole("button", { name: /^Confirm role for/ }).first();
  await confirm.click();
  await page.getByLabel("Role", { exact: true }).selectOption("champion");
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Role confirmed for/ })).toBeVisible();
  await expectNoSeriousViolations(page);
});

test("the accounts list opens an account workspace", async ({ context, page }) => {
  await signInAs(context, "operator");
  await page.goto("/accounts");
  await expect(page.getByRole("table", { name: "Accounts" })).toBeVisible();
  await page.getByRole("link", { name: "Riverbend Health" }).click();
  await expect(page).toHaveURL(/\/accounts\/acc-riverbend\/workspace$/);
});

test("lists that have nothing to show say so in the same words", async ({ context, page }) => {
  await signInAs(context, "operator");
  await page.goto("/accounts");
  await page.getByLabel("Search").fill("zzz-no-such-account");
  await expect(page.getByText(/No accounts to show/)).toBeVisible();
});
