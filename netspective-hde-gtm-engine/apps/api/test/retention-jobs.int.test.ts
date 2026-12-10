import { migrate, seedReference, SqliteDatabase } from "@gtm/db";
import { beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/index.js";
import { QuarantineService, recordAudit, verifyAuditChain } from "../src/modules/audit/index.js";
import { purgeAiInvocations } from "../src/modules/providers/index.js";
import { HandlerRegistry } from "../src/worker/registry.js";
import {
  registerRetentionHandlers,
  RETENTION_QUEUES,
  RETENTION_SCHEDULES,
} from "../src/worker/retention-handlers.js";

// Tasks T129 and T130, spec FR-053, FR-028, SC-014: every foundation retention job is scheduled daily, removes
// only what is past its period, and records an audit event. Synthetic rows only.
const NOW = new Date("2026-12-10T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const retention = loadConfig({
  NODE_ENV: "test",
  DATABASE_URL: "postgres://gtm:x@localhost:5432/gtm",
}).retention;

let db: SqliteDatabase;
let registry: HandlerRegistry;
const run = async (queue: string) => {
  const handler = registry.get(queue);
  expect(handler, queue).toBeDefined();
  await handler!({ id: "j", queue, payload: {}, attempts: 1 } as never);
};
const audits = (action: string) =>
  db.raw
    .prepare("SELECT after_summary FROM audit_event WHERE action = ? ORDER BY rowid")
    .all(action) as { after_summary: string }[];
const invocation = (id: string, occurredAt: string) =>
  db.raw
    .prepare(
      `INSERT INTO ai_invocation (id, occurred_at, provider, model, task, prompt_version_id, schema_version,
         context_type, attempt, input_tokens, output_tokens, cost_micros, latency_ms, validation_result, outcome,
         actor_type)
       VALUES (?, ?, 'fake', 'fake-model', 'extraction', 'prompt-claim-review-1.0.0', '1', 'other', 1, 1, 1, 0, 1,
         'valid', 'completed', 'system')`,
    )
    .run(id, occurredAt);

beforeEach(() => {
  db = new SqliteDatabase(":memory:");
  migrate(db);
  db.transaction((tx) => seedReference(tx));
  registry = new HandlerRegistry();
  registerRetentionHandlers(registry, {
    db,
    quarantine: new QuarantineService(
      db,
      "test-only-quarantine-key-0123456789abcdef",
      30,
      () => NOW,
    ),
    retention,
    now: () => NOW,
  });
});

describe("foundation retention jobs", () => {
  it("are all scheduled once a day", () => {
    expect(RETENTION_SCHEDULES.map((s) => [s.queue, s.everySeconds])).toEqual(
      RETENTION_QUEUES.map((q) => [q, 86_400]),
    );
    expect(registry.queues().sort()).toEqual([...RETENTION_QUEUES].sort());
  });

  it("audit retention drops whole periods past seven years, keeps the chain verifiable, and audits", async () => {
    db.transaction((tx) =>
      recordAudit(
        tx,
        {
          actorId: null,
          actorType: "system",
          action: "test.old",
          entityType: "test",
          outcome: "success",
        },
        () => new Date("2018-03-05T00:00:00Z"),
      ),
    );
    db.transaction((tx) =>
      recordAudit(
        tx,
        {
          actorId: null,
          actorType: "system",
          action: "test.new",
          entityType: "test",
          outcome: "success",
        },
        () => NOW,
      ),
    );
    await run("audit.retention");
    expect(audits("test.old")).toHaveLength(0);
    expect(audits("test.new")).toHaveLength(1);
    expect(JSON.parse(audits("audit.retention.dropped")[0]!.after_summary)).toMatchObject({
      period: "2018-03",
      rowCount: 1,
    });
    expect(verifyAuditChain(db).ok).toBe(true);
  });

  it("job retention clears details of finished jobs past the period and audits", async () => {
    const insert = (id: string, state: string, finishedAt: string | null) =>
      db.raw
        .prepare(
          `INSERT INTO job (id, queue, idempotency_key, payload, state, max_attempts, next_run_at, scheduled_by,
             last_error, created_at, updated_at, finished_at)
           VALUES (?, 'q', ?, '{"x":1}', ?, 3, ?, 'test', 'boom', ?, ?, ?)`,
        )
        .run(id, `k-${id}`, state, daysAgo(200), daysAgo(200), daysAgo(200), finishedAt);
    insert("old", "succeeded", daysAgo(retention.jobDetailDays + 1));
    insert("recent", "failed", daysAgo(1));
    insert("queued", "queued", null);
    await run("jobs.retention");
    const rows = db.raw.prepare("SELECT id, payload FROM job ORDER BY id").all() as {
      id: string;
      payload: string | null;
    }[];
    expect(rows).toEqual([
      { id: "old", payload: null },
      { id: "queued", payload: '{"x":1}' },
      { id: "recent", payload: '{"x":1}' },
    ]);
    expect(JSON.parse(audits("job.details.purged")[0]!.after_summary)).toEqual({ count: 1 });
  });

  it("idempotency retention removes expired records and audits", async () => {
    const insert = (id: string, expiresAt: string) =>
      db.raw
        .prepare(
          `INSERT INTO idempotency_record (id, actor_id, route, idempotency_key, request_hash, response_status,
             response_body, created_at, expires_at) VALUES (?, 'u', 'POST /x', ?, 'h', 201, '{}', ?, ?)`,
        )
        .run(id, `key-${id}`, daysAgo(2), expiresAt);
    insert("expired", daysAgo(1));
    insert("live", new Date(NOW.getTime() + 3_600_000).toISOString());
    await run("idempotency.retention");
    expect(
      (db.raw.prepare("SELECT id FROM idempotency_record").all() as { id: string }[]).map(
        (r) => r.id,
      ),
    ).toEqual(["live"]);
    expect(JSON.parse(audits("idempotency.purged")[0]!.after_summary)).toEqual({ count: 1 });
  });

  it("quarantine retention purges held content past the holding period and audits", async () => {
    const insert = (id: string, heldUntil: string) =>
      db.raw
        .prepare(
          `INSERT INTO quarantine_item (id, entry_point, reason_rule_ids, guard_version, content_encrypted,
             content_sha256, status, created_at, held_until) VALUES (?, 'api', '[]', '1', 'cipher', 'sha', 'held', ?, ?)`,
        )
        .run(id, daysAgo(40), heldUntil);
    insert("expired", daysAgo(1));
    insert("held", daysAgo(-5));
    await run("quarantine.retention");
    expect(
      db.raw.prepare("SELECT id, content_encrypted AS c FROM quarantine_item ORDER BY id").all(),
    ).toEqual([
      { id: "expired", c: null },
      { id: "held", c: "cipher" },
    ]);
    expect(JSON.parse(audits("quarantine.purged")[0]!.after_summary)).toEqual({ count: 1 });
  });

  it("AI invocation retention removes rows past 12 months, keeps cited ones, and audits", async () => {
    invocation("inv-old", daysAgo(400));
    invocation("inv-cited", daysAgo(400));
    invocation("inv-recent", daysAgo(30));
    db.raw.exec(
      "CREATE TABLE test_citation (id TEXT PRIMARY KEY, inv TEXT REFERENCES ai_invocation (id))",
    );
    db.raw.prepare("INSERT INTO test_citation (id, inv) VALUES ('c1', 'inv-cited')").run();
    await run("ai_invocations.retention");
    expect(
      (db.raw.prepare("SELECT id FROM ai_invocation ORDER BY id").all() as { id: string }[]).map(
        (r) => r.id,
      ),
    ).toEqual(["inv-cited", "inv-recent"]);
    expect(JSON.parse(audits("ai_invocation.purged")[0]!.after_summary)).toMatchObject({
      count: 1,
      kept_referenced: 1,
    });
    // Outside the purge the table is still append-only.
    expect(() => db.raw.prepare("DELETE FROM ai_invocation WHERE id = 'inv-recent'").run()).toThrow(
      /append-only/,
    );
  });

  it("refuses a retention period below one month", () => {
    expect(() => purgeAiInvocations(db, { retentionMonths: 0 })).toThrow(/at least 1/);
  });
});
