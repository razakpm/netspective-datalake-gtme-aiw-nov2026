import { expect, test } from "@playwright/test";
import { expectNoSeriousViolations } from "./support/a11y.js";
import { concreteRoutes } from "./support/routes.js";
import { signInAs, type E2eUser } from "./support/session.js";

// Quickstart V16 (feature 013, US6): no serious or critical accessibility violation on any route a role can open,
// on the desktop and tablet projects.
for (const user of ["operator", "executive", "approver"] as E2eUser[]) {
  test(`${user}: every route has no serious or critical violation`, async ({
    context,
    page,
    request,
  }) => {
    test.setTimeout(420_000);
    await signInAs(context, user);
    const { routes } = await concreteRoutes(request);
    const problems: string[] = [];
    for (const route of routes) {
      await page.goto(route.path);
      await page.waitForLoadState("networkidle");
      try {
        await expectNoSeriousViolations(page);
      } catch (e) {
        problems.push(`${route.path}: ${(e as Error).message.split("\n").slice(0, 6).join(" | ")}`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
}
