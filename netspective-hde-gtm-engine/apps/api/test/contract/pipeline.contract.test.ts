import type { LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildIdentityFixture, type IdentityFixture } from "../../test-support/identity-fixture.js";
import { Contract } from "../../test-support/openapi-contract.js";

// Feature 012: real responses are validated against
// specs/012-pipeline-experiments-analytics/contracts/pipeline.openapi.yaml (tasks T020, T033, T049).
const contract = new Contract("pipeline.openapi.yaml", "012-pipeline-experiments-analytics");
let fx: IdentityFixture;
let t: { admin: string; operator: string; reader: string; lead: string; none: string };
let n = 0;
let acc = 0;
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
      "idempotency-key": `pipeline-key-${++n}-padding`,
    },
    payload: payload as object | undefined,
  });
export const covered = new Set<string>();
const conforms = (path: string, method: string, res: LightMyRequestResponse) => {
  covered.add(`${method.toUpperCase()} ${path}`);
  expect(
    contract.check(path, method, res.statusCode, String(res.headers["content-type"]), res.json()),
    `${method} ${path} ${res.statusCode}: ${res.body.slice(0, 300)}`,
  ).toEqual([]);
};
const account = () => {
  const id = `acc-contract-${++acc}`;
  const at = fx.clock.now.toISOString();
  fx.db.raw
    .prepare(
      "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES (?,?,?,?,?)",
    )
    .run(id, `Synthetic Contract Account ${acc}`, `synthetic contract account ${acc}`, at, at);
  return id;
};
const open = async (accountId = account()) => {
  const r = await call(t.operator, "POST", "/opportunities", {
    accountId,
    reasonCode: "new_interest",
  });
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as { id: string; accountId: string };
};
const buyerSignal = (accountId: string) => {
  const id = `sig-contract-${accountId}`;
  const at = fx.clock.now.toISOString();
  fx.db.raw
    .prepare(
      `INSERT INTO signal (id, account_id, type_key, taxonomy_version, source_id, source_ref, source_ref_normalised,
         observation, observed_at, collected_at, reliability, extraction_method, extraction_confidence,
         evidence_status, review_status, freshness_days, fresh_until, retention_policy, retain_until,
         sensitivity, content_fingerprint, created_by, created_by_type, created_at, updated_at)
       VALUES (?,?,'implementation_guide_change',1,'default-source-official_publication',?,?,
         'The buyer said sender onboarding takes weeks.',?,?,'high','manual','high','buyer_confirmed','pending',180,?,
         'business_record','2099-01-01T00:00:00.000Z','business_contact',?,'operator-1','human',?,?)`,
    )
    .run(
      id,
      accountId,
      `ref-${id}`,
      `ref-${id}`,
      at,
      at,
      "2099-01-01T00:00:00.000Z",
      `fp-${id}`,
      at,
      at,
    );
  return id;
};

describe("opportunities (T020)", () => {
  it("openOpportunity: 201, then 409 while open, 422 for a bad reason, 403 without the right", async () => {
    const accountId = account();
    const ok = await call(t.operator, "POST", "/opportunities", {
      accountId,
      reasonCode: "new_interest",
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({
      accountId,
      stage: "target_identified",
      state: "open",
      flags: [],
    });
    conforms("/opportunities", "post", ok);
    const dup = await call(t.operator, "POST", "/opportunities", {
      accountId,
      reasonCode: "new_interest",
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().codes).toEqual(["open_opportunity_exists"]);
    conforms("/opportunities", "post", dup);
    const bad = await call(t.operator, "POST", "/opportunities", {
      accountId: account(),
      reasonCode: "because",
    });
    expect(bad.statusCode).toBe(422);
    conforms("/opportunities", "post", bad);
    const denied = await call(t.reader, "POST", "/opportunities", {
      accountId: account(),
      reasonCode: "other",
    });
    expect(denied.statusCode).toBe(403);
    conforms("/opportunities", "post", denied);
  });
  it("listOpportunities: json with filters, csv, and 403", async () => {
    const o = await open();
    await open();
    const list = await call(t.reader, "GET", "/opportunities");
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toHaveLength(2);
    conforms("/opportunities", "get", list);
    const filtered = await call(
      t.reader,
      "GET",
      `/opportunities?accountId=${o.accountId}&state=open&stage=target_identified`,
    );
    expect(filtered.json().items).toHaveLength(1);
    conforms("/opportunities", "get", filtered);
    const csv = await call(t.reader, "GET", "/opportunities?format=csv");
    expect(csv.statusCode).toBe(200);
    expect(String(csv.headers["content-type"])).toContain("text/csv");
    expect(csv.body.split("\r\n")[0]).toContain("accountId");
    const denied = await call(t.none, "GET", "/opportunities");
    expect(denied.statusCode).toBe(403);
    conforms("/opportunities", "get", denied);
    const badQuery = await call(t.reader, "GET", "/opportunities?stage=negotiation");
    expect(badQuery.statusCode).toBe(400);
  });
  it("getOpportunity: detail with history, 404 and 403", async () => {
    const o = await open();
    const r = await call(t.reader, "GET", `/opportunities/${o.id}`);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      id: o.id,
      history: [expect.objectContaining({ mode: "manual" })],
      outcomes: [],
      feedback: [],
    });
    conforms("/opportunities/{id}", "get", r);
    const missing = await call(t.reader, "GET", "/opportunities/missing");
    expect(missing.statusCode).toBe(404);
    conforms("/opportunities/{id}", "get", missing);
    const denied = await call(t.none, "GET", `/opportunities/${o.id}`);
    expect(denied.statusCode).toBe(403);
    conforms("/opportunities/{id}", "get", denied);
  });
  it("moveOpportunityStage: 200, 422 sql_not_met, 409 closed, 404 and 403 (audited)", async () => {
    const o = await open();
    const ok = await call(t.operator, "POST", `/opportunities/${o.id}/stage`, {
      to: "scoping",
      reasonCode: "progress",
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().stage).toBe("scoping");
    conforms("/opportunities/{id}/stage", "post", ok);
    const fresh = await open();
    const unmet = await call(t.operator, "POST", `/opportunities/${fresh.id}/stage`, {
      to: "qualified",
      reasonCode: "progress",
    });
    expect(unmet.statusCode).toBe(422);
    expect(unmet.json().codes).toEqual(["sql_not_met"]);
    conforms("/opportunities/{id}/stage", "post", unmet);
    const closed = await call(t.operator, "POST", `/opportunities/${o.id}/stage`, {
      to: "lost",
      reasonCode: "no_budget",
      outcome: { offerKey: null, hypotheses: [], notes: null },
    });
    expect(closed.statusCode, closed.body).toBe(200);
    expect(closed.json().outcomes).toHaveLength(1);
    conforms("/opportunities/{id}/stage", "post", closed);
    const again = await call(t.operator, "POST", `/opportunities/${o.id}/stage`, {
      to: "scoping",
      reasonCode: "progress",
    });
    expect(again.statusCode).toBe(409);
    conforms("/opportunities/{id}/stage", "post", again);
    const missing = await call(t.operator, "POST", "/opportunities/missing/stage", {
      to: "scoping",
      reasonCode: "progress",
    });
    expect(missing.statusCode).toBe(404);
    conforms("/opportunities/{id}/stage", "post", missing);
    const denied = await call(t.reader, "POST", `/opportunities/${o.id}/stage`, {
      to: "scoping",
      reasonCode: "progress",
    });
    expect(denied.statusCode).toBe(403);
    conforms("/opportunities/{id}/stage", "post", denied);
    expect(
      fx.db.raw
        .prepare(
          "SELECT count(*) n FROM audit_event WHERE action = 'opportunity.stage.refused' AND outcome = 'denied'",
        )
        .get(),
    ).toEqual({ n: 4 });
  });
  it("recordOpportunityValue: 201 with buyer evidence, the value only for holders, 422, 404 and 403", async () => {
    const o = await open();
    const signal = buyerSignal(o.accountId);
    const body = {
      amountMinor: 2_500_000,
      currency: "USD",
      evidence: { kind: "buyer_statement", id: signal },
    };
    const ok = await call(t.lead, "POST", `/opportunities/${o.id}/value`, body);
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json()).toMatchObject({ amountMinor: 2_500_000, currency: "USD" });
    conforms("/opportunities/{id}/value", "post", ok);
    const asLead = await call(t.lead, "GET", `/opportunities/${o.id}`);
    expect(asLead.json().value).toMatchObject({ amountMinor: 2_500_000 });
    conforms("/opportunities/{id}", "get", asLead);
    const asOperator = await call(t.operator, "GET", `/opportunities/${o.id}`);
    expect("value" in asOperator.json()).toBe(false);
    expect(asOperator.body).not.toContain("2500000");
    const bad = await call(t.lead, "POST", `/opportunities/${o.id}/value`, {
      ...body,
      evidence: { kind: "buyer_statement", id: "missing" },
    });
    expect(bad.statusCode).toBe(422);
    conforms("/opportunities/{id}/value", "post", bad);
    const missing = await call(t.lead, "POST", "/opportunities/missing/value", body);
    expect(missing.statusCode).toBe(404);
    conforms("/opportunities/{id}/value", "post", missing);
    const denied = await call(t.operator, "POST", `/opportunities/${o.id}/value`, body);
    expect(denied.statusCode).toBe(403);
    conforms("/opportunities/{id}/value", "post", denied);
  });
});

describe("outcomes and feedback (T033)", () => {
  it("correctOutcome: 201, 404, 422 and 403", async () => {
    const o = await open();
    const closed = await call(t.operator, "POST", `/opportunities/${o.id}/stage`, {
      to: "lost",
      reasonCode: "no_budget",
    });
    const first = closed.json().outcomes[0];
    const ok = await call(t.operator, "POST", `/opportunities/${o.id}/outcomes`, {
      correctsId: first.id,
      correctionReason: "The reason was entered wrongly.",
      hypotheses: [],
      notes: null,
    });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json()).toMatchObject({ result: "lost", correctsId: first.id });
    conforms("/opportunities/{id}/outcomes", "post", ok);
    const bad = await call(t.operator, "POST", `/opportunities/${o.id}/outcomes`, {
      correctsId: "missing",
      correctionReason: "A reason here.",
    });
    expect(bad.statusCode).toBe(422);
    conforms("/opportunities/{id}/outcomes", "post", bad);
    const missing = await call(t.operator, "POST", "/opportunities/missing/outcomes", {
      correctsId: first.id,
      correctionReason: "A reason here.",
    });
    expect(missing.statusCode).toBe(404);
    conforms("/opportunities/{id}/outcomes", "post", missing);
    const denied = await call(t.reader, "POST", `/opportunities/${o.id}/outcomes`, {
      correctsId: first.id,
      correctionReason: "A reason here.",
    });
    expect(denied.statusCode).toBe(403);
    conforms("/opportunities/{id}/outcomes", "post", denied);
  });
  it("recordFeedback: 201, 404, 422 and 403", async () => {
    const o = await open();
    const body = {
      subjectKind: "offer",
      subjectId: "offer-1",
      source: "internal_observation",
      summary: "The session ran over time.",
    };
    const ok = await call(t.operator, "POST", `/opportunities/${o.id}/feedback`, body);
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json()).toMatchObject({ evidenceStatus: "observed" });
    conforms("/opportunities/{id}/feedback", "post", ok);
    const signal = buyerSignal(o.accountId);
    const confirmed = await call(t.operator, "POST", `/opportunities/${o.id}/feedback`, {
      ...body,
      source: "buyer_statement",
      evidenceRefs: [{ kind: "buyer_statement", id: signal }],
    });
    expect(confirmed.json().evidenceStatus).toBe("buyer_confirmed");
    conforms("/opportunities/{id}/feedback", "post", confirmed);
    const bad = await call(t.operator, "POST", `/opportunities/${o.id}/feedback`, {
      ...body,
      summary: "It makes the data AI-ready.",
    });
    expect(bad.statusCode).toBe(422);
    conforms("/opportunities/{id}/feedback", "post", bad);
    const missing = await call(t.operator, "POST", "/opportunities/missing/feedback", body);
    expect(missing.statusCode).toBe(404);
    conforms("/opportunities/{id}/feedback", "post", missing);
    const denied = await call(t.reader, "POST", `/opportunities/${o.id}/feedback`, body);
    expect(denied.statusCode).toBe(403);
    conforms("/opportunities/{id}/feedback", "post", denied);
  });
});

describe("CRM pushes (T049)", () => {
  const failedPush = async () => {
    const o = await open();
    const at = fx.clock.now.toISOString();
    fx.db.raw
      .prepare(
        `INSERT INTO crm_push (id, opportunity_id, change_id, payload_json, state, attempts, last_error, next_attempt_at, created_at, updated_at)
         VALUES (?,?,?,'{}','failed',8,'crm_unavailable',?,?,?)`,
      )
      .run(`push-${o.id}`, o.id, `change-${o.id}`, at, at, at);
    return `push-${o.id}`;
  };
  it("listCrmPushes: the provider and the pushes, 403 for anyone but crm.manage", async () => {
    const id = await failedPush();
    const ok = await call(t.admin, "GET", "/crm/pushes");
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({
      provider: "none",
      items: [expect.objectContaining({ id, state: "failed", attempts: 8 })],
    });
    conforms("/crm/pushes", "get", ok);
    const filtered = await call(t.admin, "GET", "/crm/pushes?state=pending");
    expect(filtered.json().items).toEqual([]);
    conforms("/crm/pushes", "get", filtered);
    for (const token of [t.lead, t.operator, t.none]) {
      const denied = await call(token, "GET", "/crm/pushes");
      expect(denied.statusCode).toBe(403);
      conforms("/crm/pushes", "get", denied);
    }
  });
  it("retryCrmPush: 200, 409 when not failed, 404 and 403 (audited)", async () => {
    const id = await failedPush();
    const ok = await call(t.admin, "POST", `/crm/pushes/${id}/retry`, {});
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({ state: "pending", attempts: 0 });
    conforms("/crm/pushes/{id}/retry", "post", ok);
    const again = await call(t.admin, "POST", `/crm/pushes/${id}/retry`, {});
    expect(again.statusCode).toBe(409);
    conforms("/crm/pushes/{id}/retry", "post", again);
    const missing = await call(t.admin, "POST", "/crm/pushes/missing/retry", {});
    expect(missing.statusCode).toBe(404);
    conforms("/crm/pushes/{id}/retry", "post", missing);
    const denied = await call(t.lead, "POST", `/crm/pushes/${id}/retry`, {});
    expect(denied.statusCode).toBe(403);
    conforms("/crm/pushes/{id}/retry", "post", denied);
    expect(
      fx.db.raw
        .prepare(
          "SELECT count(*) n FROM audit_event WHERE action = 'crm.retry.refused' AND outcome = 'denied'",
        )
        .get(),
    ).toEqual({ n: 3 });
  });
});
