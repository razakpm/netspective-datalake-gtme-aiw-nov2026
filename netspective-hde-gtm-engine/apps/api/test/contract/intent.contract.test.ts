import type { LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildIdentityFixture, type IdentityFixture } from "../../test-support/identity-fixture.js";
import { Contract } from "../../test-support/openapi-contract.js";

// Feature 011: real responses are validated against
// specs/011-intent-next-best-action/contracts/intent.openapi.yaml (tasks T019, T028, T038, T043, T052).
const contract = new Contract("intent.openapi.yaml", "011-intent-next-best-action");
let fx: IdentityFixture;
let t: { admin: string; operator: string; reader: string; lead: string };
let n = 0;
const ACCOUNT = "acc-contract-1";
beforeEach(async () => {
  fx = await buildIdentityFixture();
  t = {
    admin: (await fx.makeUser("admin@example.org", ["administrator"])).token,
    operator: (await fx.makeUser("operator@example.org", ["gtm_operator"])).token,
    reader: (await fx.makeUser("reader@example.org", ["read_only_executive"])).token,
    lead: (await fx.makeUser("lead@example.org", ["sales_service_lead"])).token,
  };
  const at = fx.clock.now.toISOString();
  fx.db.raw
    .prepare(
      "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES (?,?,?,?,?)",
    )
    .run(ACCOUNT, "Synthetic Contract Account", "synthetic contract account", at, at);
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
      "idempotency-key": `intent-key-${++n}-padding`,
    },
    payload: payload as object | undefined,
  });
const covered = new Set<string>();
const conforms = (path: string, method: string, res: LightMyRequestResponse) => {
  covered.add(`${method.toUpperCase()} ${path}`);
  expect(
    contract.check(path, method, res.statusCode, String(res.headers["content-type"]), res.json()),
    `${method} ${path} ${res.statusCode}: ${res.body.slice(0, 300)}`,
  ).toEqual([]);
};
const evaluate = async () => {
  const r = await call(t.operator, "POST", `/accounts/${ACCOUNT}/intent/evaluations`, {});
  expect(r.statusCode, r.body).toBe(200);
  return r;
};

describe("assessments (T019)", () => {
  it("getAccountIntent: nulls before the first evaluation, then the assessment and action", async () => {
    const before = await call(t.reader, "GET", `/accounts/${ACCOUNT}/intent`);
    expect(before.json()).toMatchObject({ accountId: ACCOUNT, assessment: null, action: null });
    conforms("/accounts/{id}/intent", "get", before);
    await evaluate();
    const after = await call(t.reader, "GET", `/accounts/${ACCOUNT}/intent`);
    expect(after.json().assessment.confidence).toBe("low");
    expect(after.json().action.action).toBe("verify_icp");
    conforms("/accounts/{id}/intent", "get", after);
  });
  it("getAccountIntentHistory", async () => {
    await evaluate();
    await evaluate();
    const r = await call(t.reader, "GET", `/accounts/${ACCOUNT}/intent/history`);
    expect(r.json().assessments).toHaveLength(2);
    conforms("/accounts/{id}/intent/history", "get", r);
  });
  it("404 for an unknown account and 403 without intent.read (audited)", async () => {
    const missing = await call(t.reader, "GET", "/accounts/acc-missing/intent");
    expect(missing.statusCode).toBe(404);
    conforms("/accounts/{id}/intent", "get", missing);
    const none = await fx.makeUser("none@example.org", []);
    const denied = await call(none.token, "GET", `/accounts/${ACCOUNT}/intent/history`);
    expect(denied.statusCode).toBe(403);
    conforms("/accounts/{id}/intent/history", "get", denied);
    expect(
      fx.db.raw
        .prepare(
          "SELECT count(*) n FROM audit_event WHERE action = 'intent.read' AND outcome = 'denied' AND after_summary LIKE '%forbidden%'",
        )
        .get(),
    ).toEqual({ n: 1 });
  });
});

describe("evaluation and the queue (T028)", () => {
  it("evaluateAccountIntent: 200, 403 for a reader, 404 for an unknown account", async () => {
    conforms("/accounts/{id}/intent/evaluations", "post", await evaluate());
    const denied = await call(t.reader, "POST", `/accounts/${ACCOUNT}/intent/evaluations`, {});
    expect(denied.statusCode).toBe(403);
    conforms("/accounts/{id}/intent/evaluations", "post", denied);
    const missing = await call(t.operator, "POST", "/accounts/acc-missing/intent/evaluations", {});
    expect(missing.statusCode).toBe(404);
    conforms("/accounts/{id}/intent/evaluations", "post", missing);
  });
  it("listNextBestActions with filters and sorting; 400 for a bad filter", async () => {
    await evaluate();
    const all = await call(t.reader, "GET", "/next-best-actions");
    expect(all.json().items).toHaveLength(1);
    conforms("/next-best-actions", "get", all);
    const filtered = await call(
      t.reader,
      "GET",
      "/next-best-actions?action=verify_icp&urgency=normal&confidence=low&sort=review_at",
    );
    expect(filtered.json().items).toHaveLength(1);
    conforms("/next-best-actions", "get", filtered);
    const none = await call(
      t.reader,
      "GET",
      "/next-best-actions?state=accepted&ownerRole=gtm_operator&dueBefore=2020-01-01&flagged=true",
    );
    expect(none.json().items).toEqual([]);
    const bad = await call(t.reader, "GET", "/next-best-actions?urgency=urgent");
    expect(bad.statusCode).toBe(400);
    conforms("/next-best-actions", "get", bad);
  });
  it("getNextBestAction: 200 and 404", async () => {
    const id = (await evaluate()).json().action.id as string;
    const r = await call(t.reader, "GET", `/next-best-actions/${id}`);
    expect(r.json().why).toHaveProperty("wouldChange");
    conforms("/next-best-actions/{id}", "get", r);
    const missing = await call(t.reader, "GET", "/next-best-actions/nba-missing");
    expect(missing.statusCode).toBe(404);
    conforms("/next-best-actions/{id}", "get", missing);
  });
});

describe("decisions (T038)", () => {
  it("decideNextBestAction: 200, 400, 403, 404 and 409", async () => {
    const id = (await evaluate()).json().action.id as string;
    const noReason = await call(t.operator, "POST", `/next-best-actions/${id}/decisions`, {
      decision: "reject",
    });
    expect(noReason.statusCode).toBe(400);
    conforms("/next-best-actions/{id}/decisions", "post", noReason);
    const reader = await call(t.reader, "POST", `/next-best-actions/${id}/decisions`, {
      decision: "accept",
    });
    expect(reader.statusCode).toBe(403);
    conforms("/next-best-actions/{id}/decisions", "post", reader);
    const missing = await call(t.operator, "POST", "/next-best-actions/nba-missing/decisions", {
      decision: "accept",
    });
    expect(missing.statusCode).toBe(404);
    conforms("/next-best-actions/{id}/decisions", "post", missing);
    const ok = await call(t.operator, "POST", `/next-best-actions/${id}/decisions`, {
      decision: "reject",
      reasonCode: "not_a_fit",
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({ state: "rejected" });
    conforms("/next-best-actions/{id}/decisions", "post", ok);
    const again = await call(t.operator, "POST", `/next-best-actions/${id}/decisions`, {
      decision: "accept",
    });
    expect(again.statusCode).toBe(409);
    conforms("/next-best-actions/{id}/decisions", "post", again);
  });
  it("a replay with the same key returns the stored result", async () => {
    const id = (await evaluate()).json().action.id as string;
    const send = () =>
      fx.app.inject({
        method: "POST",
        url: `/api/v1/next-best-actions/${id}/decisions`,
        headers: {
          authorization: `Bearer ${t.operator}`,
          "idempotency-key": "intent-replay-key-0001",
        },
        payload: { decision: "accept" },
      });
    const a = await send();
    const b = await send();
    expect(a.statusCode).toBe(200);
    expect(b.json()).toEqual(a.json());
    expect(fx.db.raw.prepare("SELECT count(*) n FROM nba_decision").get()).toEqual({ n: 1 });
  });
});

describe("evaluating every account (T043)", () => {
  it("evaluateAllIntent: 202 for an administrator, 403 otherwise", async () => {
    const ok = await call(t.admin, "POST", "/intent/evaluations", {});
    expect(ok.statusCode, ok.body).toBe(202);
    expect(ok.json()).toEqual({ queued: 1 });
    conforms("/intent/evaluations", "post", ok);
    const denied = await call(t.lead, "POST", "/intent/evaluations", {});
    expect(denied.statusCode).toBe(403);
    conforms("/intent/evaluations", "post", denied);
    expect(
      fx.db.raw
        .prepare(
          "SELECT count(*) n FROM audit_event WHERE action = 'intent.evaluate_all' AND outcome = 'denied'",
        )
        .get(),
    ).toEqual({ n: 1 });
  });
});

describe("every operation (T052)", () => {
  it("has at least one conforming real response for each of the 7 operations", () => {
    const operations: string[] = [];
    for (const [path, item] of Object.entries(
      (
        contract as unknown as {
          doc: { paths: Record<string, Record<string, { operationId?: string }>> };
        }
      ).doc.paths,
    )) {
      for (const [method, op] of Object.entries(item)) {
        if (op && typeof op === "object" && op.operationId)
          operations.push(`${method.toUpperCase()} ${path}`);
      }
    }
    expect(operations).toHaveLength(7);
    expect(operations.filter((o) => !covered.has(o))).toEqual([]);
  });
});
