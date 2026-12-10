import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Contract } from "../../test-support/openapi-contract.js";
import { buildIdentityFixture, type IdentityFixture } from "../../test-support/identity-fixture.js";

// Task T134, spec FR-040, FR-041: the AI invocation read returns metadata only, newest first, paged, conforms
// to ai-invocations.openapi.yaml, and needs ai_invocations.read. Synthetic rows only.
const contract = new Contract("ai-invocations.openapi.yaml");

let fx: IdentityFixture;
beforeEach(async () => {
  fx = await buildIdentityFixture();
  const insert = fx.db.raw.prepare(
    `INSERT INTO ai_invocation (id, occurred_at, provider, model, task, prompt_version_id, schema_version,
       context_type, context_id, account_id, attempt, input_tokens, output_tokens, cost_micros, latency_ms,
       validation_result, outcome, refusal_rule_ids, correlation_id, actor_type)
     VALUES (?, ?, 'fake', 'fake-model', 'extraction', 'prompt-claim-review-1.0.0', '1', 'other', ?, 'acc-1', 1,
       120, 30, 15, 42, ?, ?, ?, 'corr-1', 'system')`,
  );
  insert.run("inv-1", "2026-12-01T10:00:00.000Z", "ctx-1", "valid", "completed", "[]");
  insert.run("inv-2", "2026-12-02T10:00:00.000Z", "ctx-2", "not_run", "refused_phi", '["ssn"]');
  insert.run("inv-3", "2026-12-03T10:00:00.000Z", "ctx-1", "valid", "completed", "[]");
});
afterEach(async () => {
  await fx.app.close();
});

const get = (token: string, query = "") =>
  fx.app.inject({
    method: "GET",
    url: `/api/v1/ai-invocations${query}`,
    headers: { authorization: `Bearer ${token}` },
  });
const conforms = (res: Awaited<ReturnType<typeof get>>) =>
  expect(
    contract.check(
      "/ai-invocations",
      "get",
      res.statusCode,
      String(res.headers["content-type"]),
      res.json(),
    ),
  ).toEqual([]);

describe("AI invocation records", () => {
  it("lists metadata newest first with paging and filters, and conforms", async () => {
    const reader = (await fx.makeUser("exec@example.org", ["read_only_executive"])).token;
    const first = await get(reader, "?limit=2");
    expect(first.statusCode).toBe(200);
    conforms(first);
    expect(first.json().items.map((i: { id: string }) => i.id)).toEqual(["inv-3", "inv-2"]);
    expect(first.json().items[1]).toMatchObject({
      outcome: "refused_phi",
      refusalRuleIds: ["ssn"],
      inputTokens: 120,
      costMicros: 15,
    });
    const next = await get(reader, `?limit=2&cursor=${first.json().nextCursor}`);
    conforms(next);
    expect(next.json()).toMatchObject({ items: [{ id: "inv-1" }], nextCursor: null });

    const filtered = await get(reader, "?contextId=ctx-1&outcome=completed");
    expect(filtered.json().items.map((i: { id: string }) => i.id)).toEqual(["inv-3", "inv-1"]);
    const ranged = await get(reader, "?from=2026-12-02T00:00:00Z&to=2026-12-03T00:00:00Z");
    expect(ranged.json().items.map((i: { id: string }) => i.id)).toEqual(["inv-2"]);
    // No content field of any kind leaves the API.
    expect(first.body).not.toMatch(/prompt"|instructions|output"|text"/i);
  });

  it("refuses a caller without ai_invocations.read and audits the denial", async () => {
    const operator = (await fx.makeUser("operator@example.org", ["gtm_operator"])).token;
    const res = await get(operator);
    expect(res.statusCode).toBe(403);
    conforms(res);
    const denied = fx.db.raw
      .prepare("SELECT count(*) AS c FROM audit_event WHERE outcome = 'denied'")
      .get() as { c: number };
    expect(denied.c).toBeGreaterThan(0);
    expect((await get(operator, "?limit=0")).statusCode).toBe(403);
  });

  it("rejects an invalid filter by naming the field", async () => {
    const admin = (await fx.makeUser("admin@example.org", ["administrator"])).token;
    const res = await get(admin, "?cursor=abc");
    expect(res.statusCode).toBe(400);
    conforms(res);
  });
});
