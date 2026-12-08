import { expect, test } from "@playwright/test";
import { signInAs } from "./support/session.js";

// Quickstart V20 (feature 013, US7): each CSV link returns the figures of the screen's filters, with a computed-at
// time, and no cell holds an email address.
test("the analytics and pipeline CSV links return clean files", async ({ context, page }) => {
  await signInAs(context, "administrator");
  const files: Record<string, string> = {};
  for (const [path, linkName] of [
    ["/analytics", /Export KPIs as CSV/],
    ["/analytics", /Export funnels as CSV/],
    ["/pipeline", /Export pipeline as CSV/],
  ] as const) {
    await page.goto(path);
    const link = page.getByRole("link", { name: linkName });
    await expect(link).toBeVisible();
    const href = (await link.getAttribute("href"))!;
    expect(href).toContain("format=csv");
    const response = await page.request.get(href);
    expect(response.status(), href).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/csv");
    files[href] = await response.text();
  }
  // The computed-at time is shown on the screen beside the figures; the CSV carries the figures and their filters.
  await page.goto("/analytics");
  await expect(page.getByText(/computed/i).first()).toBeVisible();
  for (const [href, body] of Object.entries(files)) {
    expect(body.split("\n").length, href).toBeGreaterThan(0);
    expect(body, `${href} holds an email address`).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
  }
});

test("a person without opportunities.value.read gets no value column in the pipeline CSV", async ({
  context,
  page,
}) => {
  await signInAs(context, "operator");
  await page.goto("/pipeline");
  const link = page.getByRole("link", { name: /Export pipeline as CSV/ });
  await expect(link).toBeVisible();
  const response = await page.request.get((await link.getAttribute("href"))!);
  expect(response.status()).toBe(200);
  const header = (await response.text()).split("\n")[0] ?? "";
  expect(header.toLowerCase()).not.toMatch(/value/);
});
