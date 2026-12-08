import { expect, test } from "@playwright/test";
import { signInAs } from "./support/session.js";

// Spec edge case "a session expires mid-task" (feature 013, T070): an idle session is sent to sign-in carrying
// the route it asked for, nothing of the earlier page is left behind, and a hostile return path is dropped.
test("an expired session returns to sign-in with the requested path and keeps nothing", async ({
  context,
  page,
}) => {
  await signInAs(context, "operator", { lastActivityAt: Date.now() - 24 * 3600 * 1000 });
  await page.goto("/pipeline");
  await expect(page).toHaveURL(/\/api\/auth\/signin/);
  expect(page.url()).toContain("callbackUrl");
  expect(new URL(page.url()).searchParams.get("callbackUrl")).toBe("/pipeline");
  const leftovers = await page.evaluate(() => ({
    local: Object.keys(localStorage),
    session: Object.keys(sessionStorage),
    body: document.body.innerText,
  }));
  expect(leftovers.local).toEqual([]);
  expect(leftovers.session).toEqual([]);
  expect(leftovers.body).not.toMatch(/Pipeline|Opportunit/);
});

test("a hostile callbackUrl is replaced by /", async ({ page }) => {
  for (const hostile of ["https://example.org", "//example.org"]) {
    const response = await page.request.get(
      `/api/auth/signin?callbackUrl=${encodeURIComponent(hostile)}`,
      { maxRedirects: 5 },
    );
    expect(response.status()).toBe(200);
    expect(response.url()).not.toContain("example.org");
    // The sign-in page may echo the value; Auth.js only ever redirects to a path on this site.
    const body = await response.text();
    const echoed = /name="callbackUrl" value="([^"]*)"/.exec(body)?.[1] ?? "";
    expect(echoed).not.toContain("example.org");
  }
});
