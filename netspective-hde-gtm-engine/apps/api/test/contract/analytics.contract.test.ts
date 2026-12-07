import type { LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildIdentityFixture, type IdentityFixture } from "../../test-support/identity-fixture.js";
import { Contract } from "../../test-support/openapi-contract.js";

// Feature 012: real responses are validated against
// specs/012-pipeline-experiments-analytics/contracts/pipeline.openapi.yaml (task T040, T046).
const contract = new Contract("pipeline.openapi.yaml", "012-pipeline-experiments-analytics");
let fx: IdentityFixture;
let t: { admin: string; operator: string; reader: string; lead: string; none: string };
let n = 0;
beforeEach(async () => {
  fx = await buildIdentityFixture();
  t = {
    admin: (await fx.makeUser("admin@example.org", ["administrator"])).token,
    operator: (await fx.makeUser("operator@example.org", ["gtm_operator"])).token,
    reader: (await fx.makeUser("reader@example.org", ["read_only_executive"])).token,
    lead: (await fx.makeUser("lead@example.org", ["sales_service_lead"])).token,
    none: (await fx.makeUser("none@example.org", [])).token,
  };
  // A little history: an account, an opportunity opened and moved, so there are facts to count.
  const at = fx.clock.now.toISOString();
  fx.db.raw
    .prepare(
      "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES (?,?,?,?,?)",
    )
    .run("acc-an-1", "Synthetic Analytics Account", "synthetic analytics account", at, at);
  const opened = await call(t.operator, "POST", "/opportunities", {
    accountId: "acc-an-1",
    reasonCode: "new_interest",
  });
  await call(t.operator, "POST", `/opportunities/${opened.json().id}/stage`, {
    to: "proposal",
    reasonCode: "buyer_confirmed",
  });
});
afterEach(async () => {
  await fx.app.close();
});
type Method = "GET" | "POST";
const call = (token: string | null, method: Method, url: string, payload?: unknown) =>
  fx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      "idempotency-key": `analytics-key-${++n}-padding`,
    },
    payload: payload as object | undefined,
  });
const conforms = (path: string, method: string, res: LightMyRequestResponse) => {
  expect(
    contract.check(path, method, res.statusCode, String(res.headers["content-type"]), res.json()),
    `${method} ${path} ${res.statusCode}: ${res.body.slice(0, 300)}`,
  ).toEqual([]);
};
const today = () => fx.clock.now.toISOString().slice(0, 10);
const period = () => `from=2026-01-01&to=${today()}`;

describe("analytics (T040)", () => {
  it("refreshAnalytics: 200 with the new time, 403 without the right", async () => {
    const ok = await call(t.reader, "POST", "/analytics/refresh", {});
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().ingested).toBeGreaterThan(0);
    conforms("/analytics/refresh", "post", ok);
    const denied = await call(t.none, "POST", "/analytics/refresh", {});
    expect(denied.statusCode).toBe(403);
    conforms("/analytics/refresh", "post", denied);
  });
  it("getOfferFunnels: the three funnels with their filters echoed, csv, 422 for a bad period, 403", async () => {
    await call(t.reader, "POST", "/analytics/refresh", {});
    const ok = await call(t.reader, "GET", `/analytics/offers?${period()}`);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(Object.keys(ok.json().funnels)).toEqual(["offer1", "offer6", "offer5"]);
    expect(ok.json().filters).toEqual({
      from: "2026-01-01",
      to: today(),
      icp: "all",
      offer: "all",
    });
    conforms("/analytics/offers", "get", ok);
    const one = await call(
      t.reader,
      "GET",
      `/analytics/offers?${period()}&offer=offer_6&icp=icp_2`,
    );
    expect(Object.keys(one.json().funnels)).toEqual(["offer6"]);
    conforms("/analytics/offers", "get", one);
    const csv = await call(t.reader, "GET", `/analytics/offers?${period()}&format=csv`);
    expect(csv.statusCode).toBe(200);
    expect(String(csv.headers["content-type"])).toContain("text/csv");
    expect(csv.body).toContain("offer1.requested");
    expect(csv.body).toContain("to be provided");
    expect(csv.body).not.toMatch(/@/);
    for (const bad of ["", "from=2026-02-01&to=2026-01-01", "from=nope&to=2026-01-01"]) {
      const r = await call(t.reader, "GET", `/analytics/offers?${bad}`);
      expect(r.statusCode, bad).toBe(422);
      expect(r.json().codes).toEqual(["invalid_period"]);
      conforms("/analytics/offers", "get", r);
    }
    const denied = await call(t.none, "GET", `/analytics/offers?${period()}`);
    expect(denied.statusCode).toBe(403);
    conforms("/analytics/offers", "get", denied);
  });
  it("getQualificationAnalytics and getKpis: the groups, the value only for holders, csv, 422 and 403", async () => {
    await call(t.reader, "POST", "/analytics/refresh", {});
    const q = await call(t.reader, "GET", `/analytics/qualification?${period()}`);
    expect(q.statusCode, q.body).toBe(200);
    expect(Object.keys(q.json().groups)).toEqual(["pipeline"]);
    conforms("/analytics/qualification", "get", q);
    const all = await call(t.reader, "GET", `/analytics/kpis?${period()}`);
    expect(Object.keys(all.json().groups)).toEqual([
      "icp_acquisition",
      "offer1",
      "offer6",
      "offer5",
      "pipeline",
      "operations",
    ]);
    conforms("/analytics/kpis", "get", all);
    const group = await call(t.reader, "GET", `/analytics/kpis?${period()}&group=operations`);
    expect(Object.keys(group.json().groups)).toEqual(["operations"]);
    conforms("/analytics/kpis", "get", group);
    const csv = await call(t.reader, "GET", `/analytics/kpis?${period()}&format=csv`);
    expect(csv.body).toContain("analytics-kpis-1");
    const bad = await call(t.reader, "GET", "/analytics/kpis?from=2026-03-01&to=2026-01-01");
    expect(bad.statusCode).toBe(422);
    conforms("/analytics/kpis", "get", bad);
    const denied = await call(t.none, "GET", `/analytics/kpis?${period()}`);
    expect(denied.statusCode).toBe(403);
    conforms("/analytics/kpis", "get", denied);
    const pipelineKeys = (r: LightMyRequestResponse) =>
      (r.json().groups.pipeline as { key: string }[]).map((f) => f.key);
    expect(pipelineKeys(q).filter((k) => k.startsWith("pipeline.value_sum"))).toEqual([]);
  });
  it("listTargets and updateTarget: the seeded targets, a new version, 422 and 403 (audited)", async () => {
    const list = await call(t.reader, "GET", "/analytics/targets");
    expect(list.statusCode).toBe(200);
    expect(
      list
        .json()
        .items.map((x: { kpiKey: string }) => x.kpiKey)
        .sort(),
    ).toEqual(["offer1.booked_to_held", "offer1.held_to_scoping", "offer1.request_to_held"]);
    conforms("/analytics/targets", "get", list);
    const ok = await call(t.lead, "POST", "/analytics/targets/offer1.booked_to_held", {
      value: 75,
      status: "measured",
      source: "first cohort",
      note: null,
    });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json()).toMatchObject({ versionNo: 2, value: 75, status: "measured" });
    expect(ok.json().earlier).toHaveLength(1);
    conforms("/analytics/targets/{kpiKey}", "post", ok);
    const bad = await call(t.lead, "POST", "/analytics/targets/offer1.booked_to_held", {
      value: 80,
      status: "measured",
      source: "AI-ready cohort",
    });
    expect(bad.statusCode).toBe(422);
    conforms("/analytics/targets/{kpiKey}", "post", bad);
    const denied = await call(t.operator, "POST", "/analytics/targets/offer1.booked_to_held", {
      value: 99,
      status: "measured",
      source: "x",
    });
    expect(denied.statusCode).toBe(403);
    conforms("/analytics/targets/{kpiKey}", "post", denied);
    expect(
      fx.db.raw
        .prepare(
          "SELECT count(*) n FROM audit_event WHERE action = 'analytics.target.refused' AND outcome = 'denied'",
        )
        .get(),
    ).toEqual({ n: 2 });
  });
});

describe("reports (T046)", () => {
  it("listReports, saveReportCopy and runReport: 200, 201, 404, 422 and 403", async () => {
    const list = await call(t.reader, "GET", "/analytics/reports");
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toHaveLength(8);
    conforms("/analytics/reports", "get", list);
    const denied = await call(t.none, "GET", "/analytics/reports");
    expect(denied.statusCode).toBe(403);
    conforms("/analytics/reports", "get", denied);

    const saved = await call(t.lead, "POST", "/analytics/reports", {
      reportKey: "loss_defer_reasons",
      name: "My loss reasons",
      filters: { from: "2026-01-01", to: today(), icp: "all", offer: "all" },
    });
    expect(saved.statusCode, saved.body).toBe(201);
    expect(saved.json()).toMatchObject({ system: false, name: "My loss reasons" });
    conforms("/analytics/reports", "post", saved);
    const bad = await call(t.lead, "POST", "/analytics/reports", {
      reportKey: "loss_defer_reasons",
      name: "Reversed",
      filters: { from: "2026-02-01", to: "2026-01-01" },
    });
    expect(bad.statusCode).toBe(422);
    conforms("/analytics/reports", "post", bad);
    const noRight = await call(t.none, "POST", "/analytics/reports", {
      reportKey: "time_in_stage",
      name: "X",
      filters: {},
    });
    expect(noRight.statusCode).toBe(403);
    conforms("/analytics/reports", "post", noRight);

    await call(t.reader, "POST", "/analytics/refresh", {});
    const run = await call(
      t.reader,
      "GET",
      `/analytics/reports/report-loss_defer_reasons/run?${period()}`,
    );
    expect(run.statusCode, run.body).toBe(200);
    expect(run.json().columns).toEqual(["result", "reason", "opportunities"]);
    conforms("/analytics/reports/{id}/run", "get", run);
    const copy = await call(t.lead, "GET", `/analytics/reports/${saved.json().id}/run`);
    expect(copy.statusCode, copy.body).toBe(200);
    conforms("/analytics/reports/{id}/run", "get", copy);
    const csv = await call(
      t.reader,
      "GET",
      `/analytics/reports/report-time_in_stage/run?${period()}&format=csv`,
    );
    expect(csv.statusCode).toBe(200);
    expect(String(csv.headers["content-type"])).toContain("text/csv");
    expect(csv.body.split("\r\n")[0]).toBe("stage,median_days");
    const noPeriod = await call(t.reader, "GET", "/analytics/reports/report-time_in_stage/run");
    expect(noPeriod.statusCode).toBe(422);
    conforms("/analytics/reports/{id}/run", "get", noPeriod);
    const missing = await call(t.reader, "GET", `/analytics/reports/missing/run?${period()}`);
    expect(missing.statusCode).toBe(404);
    conforms("/analytics/reports/{id}/run", "get", missing);
    const hidden = await call(
      t.operator,
      "GET",
      `/analytics/reports/${saved.json().id}/run?${period()}`,
    );
    expect(hidden.statusCode).toBe(404);
    const forbidden = await call(
      t.none,
      "GET",
      `/analytics/reports/report-time_in_stage/run?${period()}`,
    );
    expect(forbidden.statusCode).toBe(403);
    conforms("/analytics/reports/{id}/run", "get", forbidden);
  });
});
