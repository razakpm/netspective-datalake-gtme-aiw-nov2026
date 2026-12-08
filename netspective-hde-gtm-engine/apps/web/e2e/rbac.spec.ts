import { expect, test } from "@playwright/test";
import { FOUNDATION_ROLE_PERMISSIONS } from "@gtm/domain";
import { groupedNav } from "../src/lib/workspaces.js";
import { concreteRoutes } from "./support/routes.js";
import { signInAs, userToken } from "./support/session.js";

// Quickstart V2, V4, V14 and V15 (feature 013, US5): who sees what, and that the API refuses what the screen hides.
const API = "http://127.0.0.1:3999/api/v1";
const navLinks = async (page: import("@playwright/test").Page) =>
  (await page.getByRole("navigation", { name: "Main" }).getByRole("link").allTextContents())
    .map((t) => t.trim())
    .sort();

test("the read-only executive sees dashboards and no edit control on any route", async ({
  context,
  page,
  request,
}) => {
  test.setTimeout(240_000);
  await signInAs(context, "executive");
  const { routes } = await concreteRoutes(request);
  expect(routes.length).toBeGreaterThan(20);
  const held = new Set<string>(FOUNDATION_ROLE_PERMISSIONS.read_only_executive);
  for (const route of routes) {
    await page.goto(route.path);
    await expect(page.locator("main")).toBeVisible();
    expect(
      await page.locator("[data-mutates]").count(),
      `${route.path} shows an edit control to the executive`,
    ).toBe(0);
    if (held.has(route.read)) {
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    }
  }
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
});

test("the operator and the campaign approver each see only their own navigation", async ({
  browser,
}) => {
  const seen: Record<string, string[]> = {};
  for (const user of ["operator", "approver"] as const) {
    const context = await browser.newContext();
    await signInAs(context, user);
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
    seen[user] = await navLinks(page);
    const role = user === "operator" ? "gtm_operator" : "campaign_approver";
    const expected = groupedNav([...FOUNDATION_ROLE_PERMISSIONS[role]])
      .flatMap((g) => g.routes.map((r) => r.label))
      .sort();
    expect(seen[user]).toEqual(expected);
    await context.close();
  }
  expect(seen["operator"]).not.toEqual(seen["approver"]);
});

test("a user with no right sees the no-access page and no data", async ({ context, page }) => {
  await signInAs(context, "norole");
  await page.goto("/signals");
  await expect(page.getByText(/permission|no access|do not have/i).first()).toBeVisible();
  expect(await page.locator("[data-mutates]").count()).toBe(0);
});

test("a write sent directly as the executive is refused with 403 and audited", async ({
  request,
}) => {
  const executive = { authorization: `Bearer ${userToken("executive")}` };
  const admin = { authorization: `Bearer ${userToken("administrator")}` };
  const before = await (
    await request.get(`${API}/audit-events?outcome=denied&limit=200`, { headers: admin })
  ).json();
  const writes: [string, string, object][] = [
    ["PATCH", "/accounts/none", { notes: "x" }],
    ["PUT", "/relationships/none/roles", { roleInferred: "cio" }],
    ["POST", "/evidence", {}],
  ];
  for (const [method, path, data] of writes) {
    const response = await request.fetch(`${API}${path}`, {
      method,
      data,
      headers: { ...executive, "idempotency-key": `rbac-${method}-${path}-padding` },
    });
    expect(response.status(), `${method} ${path}`).toBe(403);
  }
  const after = await (
    await request.get(`${API}/audit-events?outcome=denied&limit=200`, { headers: admin })
  ).json();
  expect((after.items ?? []).length).toBeGreaterThan((before.items ?? []).length);
});
