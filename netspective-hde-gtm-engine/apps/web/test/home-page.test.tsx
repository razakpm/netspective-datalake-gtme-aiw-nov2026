import { FOUNDATION_ROLE_PERMISSIONS } from "@gtm/domain";
import { describe, expect, it } from "vitest";
import { tilesFor } from "../src/app/home/tiles.js";

const keys = (p: readonly string[]) => tilesFor(p).map((t) => t.key);
const role = (r: keyof typeof FOUNDATION_ROLE_PERMISSIONS) => [...FOUNDATION_ROLE_PERMISSIONS[r]];

describe("which tiles render", () => {
  it("gives an operator the work tiles", () => {
    const k = keys(role("gtm_operator"));
    expect(k).toContain("nba");
    expect(k).toContain("approvals_signals");
    expect(k).toContain("workshops_week");
  });

  it("gives a campaign approver the campaign and claim approvals and no pipeline or experiment tile", () => {
    const k = keys(role("campaign_approver"));
    expect(k).toContain("approvals_campaigns");
    expect(k).toContain("approvals_claims");
    expect(k).not.toContain("experiment");
  });

  it("gives the read-only executive every tile they may read, none of which needs an edit right", () => {
    const p = role("read_only_executive");
    expect(keys(p)).toEqual(
      expect.arrayContaining([
        "nba",
        "approvals_campaigns",
        "approvals_claims",
        "approvals_replies",
        "approvals_signals",
        "workshops_week",
        "capacity",
        "overdue",
        "experiment",
      ]),
    );
    for (const t of tilesFor(p)) for (const r of t.reads) expect(r.endsWith(".read")).toBe(true);
  });

  it("gives a person with no read right no tile", () => {
    expect(keys([])).toEqual([]);
    expect(keys(["users.manage"])).toEqual([]);
  });

  it("keeps the order of the dashboard: queue, approvals, week, capacity, overdue, experiments", () => {
    const all = keys(role("administrator"));
    expect(all).toEqual([
      "nba",
      "approvals_campaigns",
      "approvals_claims",
      "approvals_replies",
      "approvals_signals",
      "workshops_week",
      "capacity",
      "overdue",
      "experiment",
    ]);
  });

  it("every destination is a manifest route the tile's right opens", async () => {
    const { visibleRoutes } = await import("../src/lib/workspaces.js");
    for (const t of tilesFor(role("administrator"))) {
      for (const r of t.reads) {
        const href = t.href([r]);
        expect(
          visibleRoutes([r]).map((x) => x.path),
          `${t.key} with ${r}`,
        ).toContain(href);
      }
    }
  });
});
