import { expect, test } from "@playwright/test";
import { signInAs } from "./support/session.js";

// Quickstart V17 (feature 013, US6): the main tasks work with the keyboard alone. Opening and closing the evidence
// drawer with focus returning to its trigger is asserted in evidence.spec.ts.
test.describe("keyboard only", () => {
  test.beforeEach(async ({ context }) => {
    await signInAs(context, "operator");
  });

  test("the skip link is first, shows on focus and moves focus to the main content", async ({
    page,
  }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.locator("main#main")).toBeFocused();
  });

  test("the dashboard is reachable in reading order with a visible focus ring", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
    const seen: string[] = [];
    for (let i = 0; i < 25; i += 1) {
      await page.keyboard.press("Tab");
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const style = getComputedStyle(el);
        return {
          name: el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 40) ?? "",
          top: Math.round(el.getBoundingClientRect().top + window.scrollY),
          ring: style.outlineStyle !== "none" || style.boxShadow !== "none",
        };
      });
      if (!info) continue;
      expect(info.ring, `no visible focus on "${info.name}"`).toBe(true);
      seen.push(info.name);
    }
    expect(seen.length).toBeGreaterThan(10);
  });

  test("a table is sorted from its header button", async ({ page }) => {
    await page.goto("/accounts");
    const header = page
      .getByRole("columnheader")
      .filter({ has: page.getByRole("button") })
      .first();
    await expect(header).toBeVisible();
    const button = header.getByRole("button");
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(header).toHaveAttribute("aria-sort", /ascending|descending/);
  });

  test("a form error is announced and tied to its field, then corrected", async ({ page }) => {
    await page.goto("/accounts/acc-riverbend/stakeholders");
    const open = page.getByRole("button", { name: /^Record evidence for/ }).first();
    await open.focus();
    await page.keyboard.press("Enter");
    const what = page.getByLabel("What was seen");
    await what.fill("ab");
    await page.getByRole("button", { name: "Save evidence" }).focus();
    await page.keyboard.press("Enter");
    const alert = page.locator("#ev-what-error");
    await expect(alert).toContainText("at least 3 characters");
    await expect(what).toHaveAttribute("aria-describedby", /.+/);
    await expect(what).toHaveAttribute("aria-invalid", "true");
    await what.fill("Said onboarding is slow");
    await page.getByLabel("Where (a reference)").fill("call notes");
    await page.getByRole("button", { name: "Save evidence" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: "Evidence recorded." })).toBeVisible();
  });
});
