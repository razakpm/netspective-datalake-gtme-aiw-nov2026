import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CatalogueApiError, describeCatalogueError } from "../src/lib/catalogue-http.js";
import { browserPipelineApi as api, csvUrl, reportCsvUrl } from "../src/lib/pipeline-api.js";

// Feature 012 task T052: every one of the 26 client calls uses the right path and method, with a key on every change.
const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue(new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());
const last = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [
    string,
    RequestInit & { headers: Record<string, string> },
  ];
  return { url, method: init.method, key: init.headers["idempotency-key"], body: init.body };
};
const period = { from: "2026-12-01", to: "2026-12-31" };

describe("the pipeline client", () => {
  it.each([
    [
      () => api.listOpportunities({ state: "open", flag: "icp_excluded" }),
      "GET",
      "/api/v1/opportunities?state=open&flag=icp_excluded",
      false,
    ],
    [() => api.listOpportunities({}), "GET", "/api/v1/opportunities", false],
    [
      () => api.openOpportunity({ accountId: "a1", reasonCode: "new_interest" }),
      "POST",
      "/api/v1/opportunities",
      true,
    ],
    [() => api.getOpportunity("o 1"), "GET", "/api/v1/opportunities/o%201", false],
    [
      () => api.moveOpportunityStage("o1", { to: "scoping", reasonCode: "progress" }),
      "POST",
      "/api/v1/opportunities/o1/stage",
      true,
    ],
    [
      () => api.correctOutcome("o1", { correctsId: "x", correctionReason: "A reason." }),
      "POST",
      "/api/v1/opportunities/o1/outcomes",
      true,
    ],
    [
      () => api.recordFeedback("o1", { summary: "x" }),
      "POST",
      "/api/v1/opportunities/o1/feedback",
      true,
    ],
    [
      () =>
        api.recordOpportunityValue("o1", {
          amountMinor: 1,
          currency: "USD",
          evidence: { kind: "buyer_statement", id: "s" },
        }),
      "POST",
      "/api/v1/opportunities/o1/value",
      true,
    ],
    [() => api.listExperiments(), "GET", "/api/v1/experiments", false],
    [() => api.createExperiment({ key: "k" }), "POST", "/api/v1/experiments", true],
    [() => api.getExperiment("e1"), "GET", "/api/v1/experiments/e1", false],
    [() => api.startExperiment("e1", "2026-12-01"), "POST", "/api/v1/experiments/e1/start", true],
    [
      () => api.reviseExperiment("e1", { reason: "x" }),
      "POST",
      "/api/v1/experiments/e1/revisions",
      true,
    ],
    [
      () => api.changeExperimentCohort("e1", { add: [] }),
      "POST",
      "/api/v1/experiments/e1/cohort",
      true,
    ],
    [
      () => api.recordExperimentObservation("e1", { kind: "note" }),
      "POST",
      "/api/v1/experiments/e1/observations",
      true,
    ],
    [
      () => api.decideExperiment("e1", { decision: "fail", rationale: "Only four sessions." }),
      "POST",
      "/api/v1/experiments/e1/decisions",
      true,
    ],
    [
      () => api.getOfferFunnels({ ...period, icp: "icp_1" }),
      "GET",
      "/api/v1/analytics/offers?from=2026-12-01&to=2026-12-31&icp=icp_1",
      false,
    ],
    [
      () => api.getQualificationAnalytics(period),
      "GET",
      "/api/v1/analytics/qualification?from=2026-12-01&to=2026-12-31",
      false,
    ],
    [
      () => api.getKpis({ ...period, group: "pipeline" }),
      "GET",
      "/api/v1/analytics/kpis?from=2026-12-01&to=2026-12-31&group=pipeline",
      false,
    ],
    [() => api.refreshAnalytics(), "POST", "/api/v1/analytics/refresh", true],
    [() => api.listTargets(), "GET", "/api/v1/analytics/targets", false],
    [
      () =>
        api.updateTarget("offer1.booked_to_held", {
          value: 75,
          status: "measured",
          source: "cohort",
        }),
      "POST",
      "/api/v1/analytics/targets/offer1.booked_to_held",
      true,
    ],
    [() => api.listReports(), "GET", "/api/v1/analytics/reports", false],
    [
      () => api.saveReportCopy({ reportKey: "time_in_stage", name: "Mine", filters: period }),
      "POST",
      "/api/v1/analytics/reports",
      true,
    ],
    [
      () => api.runReport("r1", period),
      "GET",
      "/api/v1/analytics/reports/r1/run?from=2026-12-01&to=2026-12-31",
      false,
    ],
    [() => api.listCrmPushes("failed"), "GET", "/api/v1/crm/pushes?state=failed", false],
    [() => api.retryCrmPush("p1"), "POST", "/api/v1/crm/pushes/p1/retry", true],
  ] as const)("%#: %s %s", async (fn, method, url, keyed) => {
    await fn();
    const l = last();
    expect(l.method).toBe(method);
    expect(l.url).toBe(url);
    expect(Boolean(l.key)).toBe(keyed);
  });
  it("builds CSV links with the same filters as the screen", () => {
    expect(csvUrl("/analytics/kpis", { ...period, icp: "icp_2" })).toBe(
      "/api/v1/analytics/kpis?from=2026-12-01&to=2026-12-31&icp=icp_2&format=csv",
    );
    expect(reportCsvUrl("r 1", period)).toBe(
      "/api/v1/analytics/reports/r%201/run?from=2026-12-01&to=2026-12-31&format=csv",
    );
  });
});

describe("error messages for the stable codes", () => {
  it.each([
    ["human_required", /Only a person/],
    ["sql_not_met", /SQL rule/],
    ["proposal_required", /proposal/],
    ["evidence_not_buyer_confirmed", /buyer-confirmed/],
    ["pass_bar_not_met", /not met/],
    ["pass_bar_incomplete", /missing/],
    ["reason_required_after_contact", /reason/],
    ["invalid_period", /period/],
    ["phi_guard", /may contain/],
  ])("%s", (code, pattern) => {
    expect(describeCatalogueError(new CatalogueApiError(422, [code]))).toMatch(pattern);
  });
  it("never shows the server's own text for an unknown code", () => {
    expect(describeCatalogueError(new CatalogueApiError(500, ["boom"]))).toBe(
      "Something went wrong. Please try again.",
    );
  });
});
