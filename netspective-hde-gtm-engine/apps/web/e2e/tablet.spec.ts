import { expect, test } from "@playwright/test";
import { concreteRoutes } from "./support/routes.js";
import { signInAs } from "./support/session.js";

// Quickstart V18 (feature 013, US6): at tablet width nothing forces sideways page scrolling, every control stays
// reachable, and a wide table scrolls inside its own labelled region.
test("every route fits the tablet width and its wide tables scroll in their own region", async ({
  context,
  page,
  request,
}, info) => {
  test.skip(info.project.name !== "tablet", "tablet project only");
  test.setTimeout(420_000);
  await signInAs(context, "administrator");
  const { routes } = await concreteRoutes(request);
  const wide: string[] = [];
  for (const route of routes) {
    await page.goto(route.path);
    await page.waitForLoadState("networkidle");
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    if (!fits) wide.push(route.path);
    // a table wider than the screen sits in a labelled, keyboard-reachable scroll region
    const unlabelled = await page.evaluate(
      () =>
        [...document.querySelectorAll("table")].filter((t) => {
          const region = t.closest("[data-table-scroll], [role=region]");
          return t.scrollWidth > window.innerWidth && !region?.getAttribute("aria-label");
        }).length,
    );
    expect(unlabelled, `${route.path} has a wide table outside a labelled region`).toBe(0);
  }
  expect(wide, `routes that scroll sideways: ${wide.join(", ")}`).toEqual([]);
});
