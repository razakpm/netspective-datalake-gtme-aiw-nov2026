import { readdirSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { FOUNDATION_ROLE_PERMISSIONS, PERMISSIONS } from "@gtm/domain";
import { EXEMPT_PAGES, WORKSPACES, groupedNav, visibleRoutes } from "../src/lib/workspaces.js";

const APP = resolve(import.meta.dirname, "../src/app");

function pagePaths(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) pagePaths(full, out);
    else if (name === "page.tsx") {
      const route = "/" + relative(APP, dir).split(sep).join("/");
      out.push(route === "/." || route === "/" ? "/" : route);
    }
  }
  return out;
}

const allRoutes = WORKSPACES.flatMap((w) => w.routes);

describe("workspace manifest", () => {
  it("names only permissions that exist", () => {
    const known = new Set<string>(PERMISSIONS);
    for (const r of allRoutes) {
      expect(known.has(r.read), `${r.path} read ${r.read}`).toBe(true);
      for (const e of r.edit) expect(known.has(e), `${r.path} edit ${e}`).toBe(true);
    }
  });

  it("lists every page.tsx or exempts it explicitly", () => {
    const listed = new Set([...allRoutes.map((r) => r.path), ...EXEMPT_PAGES]);
    const missing = pagePaths(APP).filter((p) => !listed.has(p));
    expect(missing).toEqual([]);
  });

  it("has unique route paths", () => {
    // /requests is shared deliberately by Requests and Notices, which differ in the right they need.
    const keys = allRoutes.map((r) => `${r.path}|${r.read}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("gives the read-only executive visible routes but none of their edit rights", () => {
    const held = [...FOUNDATION_ROLE_PERMISSIONS.read_only_executive];
    const routes = visibleRoutes(held);
    expect(routes.length).toBeGreaterThan(0);
    for (const r of routes) for (const e of r.edit) expect(held).not.toContain(e);
  });

  it("shows one group for a role with exactly one read right", () => {
    expect(groupedNav(["signals.read"]).map((g) => g.key)).toEqual(["signal_feed"]);
    expect(groupedNav([])).toEqual([]);
  });

  it("omits a group with no visible route and keeps the first-listed order", () => {
    const groups = groupedNav(["offers.read", "claims.read"]);
    expect(groups.map((g) => g.key)).toEqual(["offer"]);
    expect(groups[0]!.routes.map((r) => r.label)).toEqual(["Offers", "Claims"]);
  });

  it("only offers nav links for routes marked inNav", () => {
    for (const g of groupedNav([...PERMISSIONS]))
      for (const r of g.routes) expect(r.inNav).toBe(true);
  });
});
