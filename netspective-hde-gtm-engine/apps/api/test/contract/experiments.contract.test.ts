import type { LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildIdentityFixture, type IdentityFixture } from "../../test-support/identity-fixture.js";
import { Contract } from "../../test-support/openapi-contract.js";

// Feature 012: real responses are validated against
// specs/012-pipeline-experiments-analytics/contracts/pipeline.openapi.yaml (task T027).
const contract = new Contract("pipeline.openapi.yaml", "012-pipeline-experiments-analytics");
let fx: IdentityFixture;
let t: { admin: string; operator: string; reader: string; lead: string; none: string };
let n = 0;
const SEED = "experiment-offer1-two-week-validation";
beforeEach(async () => {
  fx = await buildIdentityFixture();
  t = {
    admin: (await fx.makeUser("admin@example.org", ["administrator"])).token,
    operator: (await fx.makeUser("operator@example.org", ["gtm_operator"])).token,
    reader: (await fx.makeUser("reader@example.org", ["read_only_executive"])).token,
    lead: (await fx.makeUser("lead@example.org", ["sales_service_lead"])).token,
    none: (await fx.makeUser("none@example.org", [])).token,
  };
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
      "idempotency-key": `experiment-key-${++n}-padding`,
    },
    payload: payload as object | undefined,
  });
const conforms = (path: string, method: string, res: LightMyRequestResponse) => {
  expect(
    contract.check(path, method, res.statusCode, String(res.headers["content-type"]), res.json()),
    `${method} ${path} ${res.statusCode}: ${res.body.slice(0, 300)}`,
  ).toEqual([]);
};
const account = (id: string) => {
  const at = fx.clock.now.toISOString();
  fx.db.raw
    .prepare(
      "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES (?,?,?,?,?)",
    )
    .run(id, `Synthetic ${id}`, `synthetic ${id}`, at, at);
  return id;
};
const start = async () => {
  const r = await call(t.operator, "POST", `/experiments/${SEED}/start`, {
    startedOn: "2026-12-01",
  });
  expect(r.statusCode, r.body).toBe(200);
  return r;
};

describe("experiments (T027)", () => {
  it("listExperiments and getExperiment: the seed, then 404 and 403", async () => {
    const list = await call(t.reader, "GET", "/experiments");
    expect(list.statusCode).toBe(200);
    expect(list.json().items[0]).toMatchObject({
      key: "offer1-two-week-validation",
      state: "draft",
    });
    conforms("/experiments", "get", list);
    const one = await call(t.reader, "GET", `/experiments/${SEED}`);
    expect(one.statusCode).toBe(200);
    expect(one.json().evaluation.criteria).toHaveLength(4);
    conforms("/experiments/{id}", "get", one);
    const missing = await call(t.reader, "GET", "/experiments/missing");
    expect(missing.statusCode).toBe(404);
    conforms("/experiments/{id}", "get", missing);
    for (const url of ["/experiments", `/experiments/${SEED}`]) {
      const denied = await call(t.none, "GET", url);
      expect(denied.statusCode).toBe(403);
      conforms(url.includes(SEED) ? "/experiments/{id}" : "/experiments", "get", denied);
    }
  });
  it("createExperiment: 201, 422 for a bad design, 403", async () => {
    const seed = (await call(t.reader, "GET", `/experiments/${SEED}`)).json();
    const input = {
      key: "offer6-validation",
      name: "Offer 6 validation",
      hypothesis: "A hypothesis.",
      design: seed.design,
      passBar: seed.passBar,
    };
    const ok = await call(t.operator, "POST", "/experiments", input);
    expect(ok.statusCode, ok.body).toBe(201);
    conforms("/experiments", "post", ok);
    const bad = await call(t.operator, "POST", "/experiments", {
      ...input,
      key: "another-one",
      design: { phases: [] },
    });
    expect(bad.statusCode).toBe(422);
    conforms("/experiments", "post", bad);
    const denied = await call(t.reader, "POST", "/experiments", input);
    expect(denied.statusCode).toBe(403);
    conforms("/experiments", "post", denied);
  });
  it("startExperiment: 200, then 409, 404 and 403", async () => {
    const ok = await start();
    expect(ok.json()).toMatchObject({
      state: "running",
      startedOn: "2026-12-01",
      endsOn: "2026-12-15",
    });
    conforms("/experiments/{id}/start", "post", ok);
    const again = await call(t.operator, "POST", `/experiments/${SEED}/start`, {
      startedOn: "2026-12-02",
    });
    expect(again.statusCode).toBe(409);
    conforms("/experiments/{id}/start", "post", again);
    const denied = await call(t.reader, "POST", `/experiments/${SEED}/start`, {
      startedOn: "2026-12-02",
    });
    expect(denied.statusCode).toBe(403);
    conforms("/experiments/{id}/start", "post", denied);
  });
  it("reviseExperiment: 422 without a reason after start, then 200 with one, and 403", async () => {
    await start();
    const passBar = (await call(t.reader, "GET", `/experiments/${SEED}`)).json().passBar;
    const bad = await call(t.operator, "POST", `/experiments/${SEED}/revisions`, {
      endsOn: "2026-12-30",
    });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().codes).toEqual(["reason_required_after_contact"]);
    conforms("/experiments/{id}/revisions", "post", bad);
    const ok = await call(t.operator, "POST", `/experiments/${SEED}/revisions`, {
      passBar,
      endsOn: "2026-12-30",
      reason: "The window needed more time.",
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({ versionNo: 2, endsOn: "2026-12-30" });
    conforms("/experiments/{id}/revisions", "post", ok);
    const denied = await call(t.reader, "POST", `/experiments/${SEED}/revisions`, {
      endsOn: "2026-12-31",
      reason: "The window needed more time.",
    });
    expect(denied.statusCode).toBe(403);
    conforms("/experiments/{id}/revisions", "post", denied);
  });
  it("changeExperimentCohort: 200, 422 and 403", async () => {
    const a = account("acc-cohort-1");
    const ok = await call(t.operator, "POST", `/experiments/${SEED}/cohort`, {
      add: [{ accountId: a, contactId: null }],
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toHaveLength(1);
    conforms("/experiments/{id}/cohort", "post", ok);
    const bad = await call(t.operator, "POST", `/experiments/${SEED}/cohort`, {
      add: [{ accountId: "missing" }],
    });
    expect(bad.statusCode).toBe(422);
    conforms("/experiments/{id}/cohort", "post", bad);
    const denied = await call(t.reader, "POST", `/experiments/${SEED}/cohort`, { add: [] });
    expect(denied.statusCode).toBe(403);
    conforms("/experiments/{id}/cohort", "post", denied);
  });
  it("recordExperimentObservation: 201, 422 for patient-like text, 403", async () => {
    const body = { kind: "note", text: "Called the account lead.", observedOn: "2026-12-02" };
    const ok = await call(t.operator, "POST", `/experiments/${SEED}/observations`, body);
    expect(ok.statusCode, ok.body).toBe(201);
    conforms("/experiments/{id}/observations", "post", ok);
    const bad = await call(t.operator, "POST", `/experiments/${SEED}/observations`, {
      ...body,
      text: "Patient: Jordan Testcase, MRN: 00123456, admitted.",
    });
    expect(bad.statusCode).toBe(422);
    conforms("/experiments/{id}/observations", "post", bad);
    const denied = await call(t.reader, "POST", `/experiments/${SEED}/observations`, body);
    expect(denied.statusCode).toBe(403);
    conforms("/experiments/{id}/observations", "post", denied);
  });
  it("decideExperiment: 422 for pass, 201 for a person, 409 when decided, 404, and 403 for an operator (audited)", async () => {
    await start();
    const pass = await call(t.lead, "POST", `/experiments/${SEED}/decisions`, {
      decision: "pass",
      rationale: "Looks good to the lead.",
    });
    expect(pass.statusCode).toBe(422);
    expect(pass.json().codes).toEqual(["pass_bar_not_met"]);
    conforms("/experiments/{id}/decisions", "post", pass);
    const denied = await call(t.operator, "POST", `/experiments/${SEED}/decisions`, {
      decision: "fail",
      rationale: "The operator tries.",
    });
    expect(denied.statusCode).toBe(403);
    conforms("/experiments/{id}/decisions", "post", denied);
    const ok = await call(t.lead, "POST", `/experiments/${SEED}/decisions`, {
      decision: "fail",
      rationale: "Only four sessions were held.",
      fallback: "prioritise_offer6_icp2",
    });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json()).toMatchObject({ decision: "fail", fallback: "prioritise_offer6_icp2" });
    expect(ok.json().counts.criteria).toHaveLength(4);
    conforms("/experiments/{id}/decisions", "post", ok);
    const again = await call(t.lead, "POST", `/experiments/${SEED}/decisions`, {
      decision: "fail",
      rationale: "A second attempt after deciding.",
    });
    expect(again.statusCode).toBe(409);
    conforms("/experiments/{id}/decisions", "post", again);
    const missing = await call(t.lead, "POST", "/experiments/missing/decisions", {
      decision: "fail",
      rationale: "No such experiment.",
    });
    expect(missing.statusCode).toBe(404);
    conforms("/experiments/{id}/decisions", "post", missing);
    expect(
      fx.db.raw
        .prepare(
          "SELECT count(*) n FROM audit_event WHERE action = 'experiment.decide.refused' AND outcome = 'denied'",
        )
        .get(),
    ).toEqual({ n: 4 });
  });
});
