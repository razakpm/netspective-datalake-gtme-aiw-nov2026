import { expect, test } from "@playwright/test";
import { concreteRoutes } from "./support/routes.js";
import { signInAs, userToken } from "./support/session.js";

// Quickstart V19 and V20 (feature 013, US7): patient-like text sent to a guarded route is refused and held; it, and
// the words the product never uses, appear on no screen; and opening a screen is a read (no success audit record).
const API = "http://127.0.0.1:3999/api/v1";
const SSN = "123-45-6789";
const FORBIDDEN = [/forecast/i, /weighted pipeline/i, /probability/i, /deal value/i, /AI-ready/i];

test("patient-like text appears nowhere, no forbidden term appears, and reading writes no audit record", async ({
  context,
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const admin = { authorization: `Bearer ${userToken("administrator")}` };
  const operator = { authorization: `Bearer ${userToken("operator")}` };

  // Seed: a guarded write that carries patient-like text is refused and held.
  const refused = await request.post(`${API}/claims`, {
    headers: { ...operator, "idempotency-key": "phi-seed-claim-padding" },
    data: { text: `Reach them on file ${SSN} about it.`, kind: "capability" },
  });
  expect(refused.ok()).toBe(false);

  const successCount = async () =>
    (
      (await (
        await request.get(`${API}/audit-events?outcome=success&limit=200`, { headers: admin })
      ).json()) as {
        items?: unknown[];
        total?: number;
      }
    ).total ??
    (
      (await (
        await request.get(`${API}/audit-events?outcome=success&limit=200`, { headers: admin })
      ).json()) as {
        items?: unknown[];
      }
    ).items?.length ??
    0;
  const before = await successCount();

  const consoleText: string[] = [];
  page.on("console", (m) => consoleText.push(m.text()));
  await signInAs(context, "administrator");
  const { routes } = await concreteRoutes(request);
  for (const route of routes) {
    await page.goto(route.path);
    await page.waitForLoadState("networkidle");
    const text = await page.evaluate(() => document.body.innerText + document.body.innerHTML);
    expect(text, `${route.path} shows patient-like text`).not.toContain(SSN);
    const visible = await page.evaluate(() => document.body.innerText);
    for (const term of FORBIDDEN) {
      expect(visible, `${route.path} uses a forbidden term ${term}`).not.toMatch(term);
    }
  }
  expect(consoleText.join("\n")).not.toContain(SSN);
  expect(await successCount()).toBe(before);
});
