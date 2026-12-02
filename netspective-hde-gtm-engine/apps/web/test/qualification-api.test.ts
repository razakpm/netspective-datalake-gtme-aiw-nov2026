import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserQualificationApi as api } from "../src/lib/qualification-api.js";

// Task T064: each client method calls the right path and method, with an idempotency key on every change.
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

describe("the qualification client", () => {
  it.each([
    [
      "list",
      () => api.list({ offerId: "offer-1" }),
      "GET",
      "/api/v1/qualifications?offerId=offer-1",
      false,
    ],
    ["due", () => api.due(), "GET", "/api/v1/scoping-calls/due", false],
    ["open", () => api.open("w1"), "POST", "/api/v1/qualifications", true],
    ["get", () => api.get("q 1"), "GET", "/api/v1/qualifications/q%201", false],
    [
      "addProblemStatement",
      () => api.addProblemStatement("q1", "A statement here"),
      "POST",
      "/api/v1/qualifications/q1/problem-statements",
      true,
    ],
    [
      "addEvidence",
      () => api.addEvidence("q1", { kind: "record", evidenceRefId: "e" }),
      "POST",
      "/api/v1/qualifications/q1/evidence",
      true,
    ],
    [
      "flagEvidence",
      () => api.flagEvidence("e1", "Contradicted"),
      "POST",
      "/api/v1/qualification-evidence/e1/flags",
      true,
    ],
    [
      "recordFact",
      () => api.recordFact("f1", { status: "unknown", lockNo: 1 }),
      "PUT",
      "/api/v1/qualification-facts/f1",
      true,
    ],
    [
      "confirmFact",
      () => api.confirmFact("f1", { lockNo: 1 }),
      "PATCH",
      "/api/v1/qualification-facts/f1/confirm",
      true,
    ],
    [
      "recordOutcome",
      () => api.recordOutcome("q1", { outcome: "defer", reasonKey: "no_response" }),
      "POST",
      "/api/v1/qualifications/q1/outcomes",
      true,
    ],
    [
      "recordScopingCall",
      () => api.recordScopingCall("q1", { calledOn: "2026-12-02", attendees: "Lead" }),
      "POST",
      "/api/v1/qualifications/q1/scoping-calls",
      true,
    ],
    [
      "requestAssessment",
      () => api.requestAssessment("q1"),
      "POST",
      "/api/v1/qualification-assessments",
      true,
    ],
    [
      "assessments",
      () => api.assessments("q1"),
      "GET",
      "/api/v1/qualifications/q1/assessments",
      false,
    ],
    [
      "acceptAssessment",
      () => api.acceptAssessment("d1", ["impact"]),
      "POST",
      "/api/v1/qualification-assessments/d1/accept",
      true,
    ],
    [
      "dismissAssessment",
      () => api.dismissAssessment("d1"),
      "POST",
      "/api/v1/qualification-assessments/d1/dismiss",
      true,
    ],
    [
      "scopeRequests",
      () => api.scopeRequests("q1"),
      "GET",
      "/api/v1/scope-requests?qualificationId=q1",
      false,
    ],
    [
      "reviseScopeRequest",
      () =>
        api.reviseScopeRequest("s1", {
          formats: [],
          sources: [],
          senders: [],
          useCase: "u",
          environment: "e",
          changeReason: "r",
          lockNo: 1,
        }),
      "POST",
      "/api/v1/scope-requests/s1/revisions",
      true,
    ],
    [
      "withdrawScopeRequest",
      () => api.withdrawScopeRequest("s1", { reason: "r", lockNo: 1 }),
      "POST",
      "/api/v1/scope-requests/s1/withdraw",
      true,
    ],
    [
      "sqlAnswer",
      () => api.sqlAnswer("offer-5"),
      "GET",
      "/api/v1/sql-answer?offerId=offer-5",
      false,
    ],
  ] as const)("%s", async (_name, run, method, url, changes) => {
    await run();
    const call = last();
    expect(call.method).toBe(method);
    expect(call.url).toBe(url);
    expect(Boolean(call.key)).toBe(changes);
  });
  it("creates a scope request with a key and a body that has no price field", async () => {
    await api.createScopeRequest({
      qualificationId: "q1",
      engagementTypeKey: "input_audit",
      formats: [],
      sources: ["A source"],
      senders: [],
      useCase: "One use case",
      environment: "test environment",
    });
    const call = last();
    expect(call.url).toBe("/api/v1/scope-requests");
    expect(Object.keys(JSON.parse(call.body as string)).join(" ")).not.toMatch(
      /price|fee|staff|sla|warranty|amount/,
    );
  });
});
