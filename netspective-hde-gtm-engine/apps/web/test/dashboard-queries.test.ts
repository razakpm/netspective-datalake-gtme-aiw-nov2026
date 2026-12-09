import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  CAP,
  TILE_FILTERS,
  TILE_PATHS,
  approvalsCampaigns,
  approvalsClaims,
  approvalsReplies,
  approvalsSignals,
  capacity,
  experimentStatus,
  nba,
  overdue,
  workshopsThisWeek,
  type Get,
} from "../src/lib/dashboard-queries.js";

const TZ = "America/New_York";
const NOW = new Date("2026-12-09T15:00:00Z"); // Wednesday; the business week is 2026-12-07 to 2026-12-13

function fake(routes: Record<string, unknown>): { get: Get; calls: string[] } {
  const calls: string[] = [];
  const get = (async (path: string) => {
    calls.push(path);
    if (!(path in routes)) throw new Error(`unexpected GET ${path}`);
    const v = routes[path];
    if (v instanceof Error) throw v;
    return v;
  }) as Get;
  return { get, calls };
}
const many = (n: number, make: (i: number) => object) =>
  Array.from({ length: n }, (_, i) => make(i));

describe("nba", () => {
  it("reads open actions by urgency, counts them and offers the three most urgent as links", async () => {
    const items = many(5, (i) => ({
      id: `a${i}`,
      accountName: `Acct ${i}`,
      action: "send_follow_up",
      urgency: "high",
    }));
    const { get, calls } = fake({ "/next-best-actions?state=open&sort=score": { items } });
    const r = await nba(get);
    expect(calls).toEqual(["/next-best-actions?state=open&sort=score"]);
    expect(r.count).toBe(5);
    expect(r.items).toHaveLength(3);
    expect(r.items[0]!.href).toBe("/next-best-actions");
    expect(r.capped).toBe(false);
  });
  it("reports capped beyond the cap", async () => {
    const { get } = fake({
      "/next-best-actions?state=open&sort=score": {
        items: many(CAP + 30, (i) => ({ id: `a${i}`, accountName: "x", action: "y" })),
      },
    });
    const r = await nba(get);
    expect(r.count).toBe(CAP);
    expect(r.capped).toBe(true);
  });
});

describe("approvals", () => {
  it("campaigns awaiting approval", async () => {
    const { get, calls } = fake({
      "/campaigns?state=awaiting_approval": [{ id: "c1", name: "Friction Map" }],
    });
    const r = await approvalsCampaigns(get);
    expect(calls).toEqual(["/campaigns?state=awaiting_approval"]);
    expect(r.count).toBe(1);
    expect(r.items[0]).toEqual({ label: "Friction Map", href: "/campaigns/c1" });
  });
  it("claims in review and needing review are summed", async () => {
    const { get, calls } = fake({
      "/claims?status=in_review": { items: [{ id: "k1", text: "A claim" }] },
      "/claims?status=needs_review": {
        items: [
          { id: "k2", text: "Another" },
          { id: "k3", text: "Third" },
        ],
      },
    });
    const r = await approvalsClaims(get);
    expect(calls.sort()).toEqual(["/claims?status=in_review", "/claims?status=needs_review"]);
    expect(r.count).toBe(3);
  });
  it("replies whose draft awaits approval", async () => {
    const { get, calls } = fake({
      "/replies?filter=awaiting_approval": {
        items: [{ id: "r1", accountName: "Northvale", preview: "hello" }],
      },
    });
    const r = await approvalsReplies(get);
    expect(calls).toEqual(["/replies?filter=awaiting_approval"]);
    expect(r.items[0]!.href).toBe("/replies/r1");
  });
  it("signals pending review", async () => {
    const { get, calls } = fake({
      "/signals?reviewStatus=pending": { items: [{ id: "s1", observation: "New IG release" }] },
    });
    const r = await approvalsSignals(get);
    expect(calls).toEqual(["/signals?reviewStatus=pending"]);
    expect(r.count).toBe(1);
  });
});

describe("workshopsThisWeek", () => {
  it("keeps booked workshops inside the business week", async () => {
    const { get, calls } = fake({
      "/workshops?state=booked": {
        items: [
          {
            id: "w1",
            offerKey: "offer-1",
            accountName: "Northvale",
            scheduledAt: "2026-12-10T15:00:00Z",
          },
          {
            id: "w2",
            offerKey: "offer-6",
            accountName: "Riverbend",
            scheduledAt: "2026-12-14T15:00:00Z",
          },
          {
            id: "w3",
            offerKey: "offer-6",
            accountName: "Lakeshore",
            scheduledAt: "2026-12-06T15:00:00Z",
          },
          { id: "w4", offerKey: "offer-1", accountName: "Unscheduled", scheduledAt: null },
        ],
      },
    });
    const r = await workshopsThisWeek(get, NOW, TZ);
    expect(calls).toEqual(["/workshops?state=booked"]);
    expect(r.items.map((i) => i.href)).toEqual(["/workshops/w1"]);
    expect(r.count).toBe(1);
  });
});

describe("capacity", () => {
  it("lists each offer with used and limit, and says when no limit is set", async () => {
    const { get } = fake({
      "/offers": {
        items: [
          {
            id: "o1",
            key: "offer-1",
            name: "Friction Map",
            capacity: { state: "room", limit: 3, used: 1 },
          },
          {
            id: "o6",
            key: "offer-6",
            name: null,
            capacity: { state: "no_limit_set", limit: null, used: 0 },
          },
          {
            id: "o5",
            key: "offer-5",
            name: "Register",
            capacity: { state: "exhausted", limit: 2, used: 2 },
          },
        ],
      },
    });
    const r = await capacity(get);
    expect(r.items.map((i) => i.label)).toEqual([
      "Friction Map: 1 of 3 used",
      "offer-6: limit not set",
      "Register: 2 of 2 used (full)",
    ]);
    expect(r.count).toBe(3);
  });
});

describe("overdue", () => {
  it("adds scoping calls past the target and open actions past their review date", async () => {
    const { get, calls } = fake({
      "/scoping-calls/due": {
        items: [
          {
            workshopId: "w1",
            accountName: "Riverbend",
            overdueBusinessDays: 1,
            approaching: false,
            dueOn: "2026-12-04",
          },
          {
            workshopId: "w2",
            accountName: "Northvale",
            overdueBusinessDays: 0,
            approaching: true,
            dueOn: "2026-12-10",
          },
        ],
        targetBusinessDays: 5,
      },
      "/next-best-actions?state=open&sort=score": {
        items: [
          { id: "a1", accountName: "Lakeshore", action: "x", reviewAt: "2026-12-01" },
          { id: "a2", accountName: "Helix", action: "x", reviewAt: "2026-12-20" },
        ],
      },
    });
    const r = await overdue(get, NOW, TZ);
    expect(calls).toContain("/scoping-calls/due");
    expect(r.count).toBe(2);
    expect(r.items.map((i) => i.label)[0]).toMatch(/Riverbend.*1 business day.*scoping/i);
    expect(r.items.map((i) => i.label).join("|")).toMatch(/Lakeshore/);
    expect(r.items.map((i) => i.label).join("|")).not.toMatch(/Helix|Northvale/);
  });
  it("can read only the part the person may read", async () => {
    const { get, calls } = fake({ "/scoping-calls/due": { items: [], targetBusinessDays: 5 } });
    const r = await overdue(get, NOW, TZ, { scoping: true, actions: false });
    expect(calls).toEqual(["/scoping-calls/due"]);
    expect(r.count).toBe(0);
  });
});

describe("experimentStatus", () => {
  it("shows the Offer 1 validation: state, window and each criterion", async () => {
    const { get } = fake({
      "/experiments": {
        items: [
          { id: "e6", key: "offer-6-trial", name: "Offer 6" },
          { id: "e1", key: "offer-1-validation", name: "Offer 1 validation" },
        ],
      },
      "/experiments/e1": {
        id: "e1",
        key: "offer-1-validation",
        name: "Offer 1 validation",
        state: "running",
        startedOn: "2026-12-01",
        endsOn: "2027-01-12",
        evaluation: {
          criteria: [
            { key: "sessions", state: "met" },
            { key: "delay_owner", state: "not_met" },
            { key: "buyer", state: "incomplete" },
          ],
        },
      },
    });
    const r = await experimentStatus(get);
    expect(r.items[0]!.label).toMatch(/Offer 1 validation: running, 2026-12-01 to 2027-01-12/);
    expect(r.items.map((i) => i.label)).toContain("sessions: met");
    expect(r.items.map((i) => i.label)).toContain("buyer: incomplete");
    expect(r.count).toBe(1);
  });
  it("says nothing when there is no experiment", async () => {
    const { get } = fake({ "/experiments": { items: [] } });
    expect((await experimentStatus(get)).count).toBe(0);
  });
});

describe("a failing read", () => {
  it("rejects so the tile shows its own error", async () => {
    const { get } = fake({ "/signals?reviewStatus=pending": new Error("boom") });
    await expect(approvalsSignals(get)).rejects.toThrow("boom");
  });
  it("is not retried or swallowed", async () => {
    const get = vi.fn().mockRejectedValue(new Error("x"));
    await expect(nba(get as unknown as Get)).rejects.toThrow();
    expect(get).toHaveBeenCalledTimes(1);
  });
});

// The due-scoping list and the experiment list have no filter to preset: their tiles read the same unfiltered call.
describe("destination screens share the tile query", () => {
  const dest = [
    "../src/app/next-best-actions/nba-queue.tsx",
    "../src/app/campaigns/approvals/approval-queue.tsx",
    "../src/app/claims/claims-view.tsx",
    "../src/app/replies/reply-inbox.tsx",
    "../src/app/signals/signals-view.tsx",
    "../src/app/workshops/workshops-view.tsx",
  ];
  it.each(dest)("%s imports dashboard-queries", (file) => {
    expect(readFileSync(resolve(import.meta.dirname, file), "utf8")).toContain("dashboard-queries");
  });
});

describe("the next-best-actions tile request", () => {
  it("only uses a sort the API accepts", () => {
    // The API validates the list query strictly: an unknown sort is a 400, which shows as "Could not load".
    const source = readFileSync(
      resolve(import.meta.dirname, "../../api/src/modules/intent/actions.ts"),
      "utf8",
    );
    const allowed = /sort: z\.enum\(\[([^\]]+)\]\)/
      .exec(source)?.[1]
      ?.match(/"([a-z_]+)"/g)
      ?.map((v) => v.slice(1, -1));
    expect(allowed, "the sort values found in the intent list query").toContain("score");
    expect(allowed).toContain(TILE_FILTERS.nba.sort);
    expect(new URL(TILE_PATHS.nba, "http://x").searchParams.get("sort")).toBe(
      TILE_FILTERS.nba.sort,
    );
  });
});
