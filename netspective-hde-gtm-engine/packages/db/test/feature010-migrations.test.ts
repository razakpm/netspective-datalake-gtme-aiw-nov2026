import { describe, expect, it } from "vitest";
import { migrate, seedReference, SqliteDatabase } from "../src/index.js";
import { COLUMN_CLASSIFICATION } from "../src/classification.js";

// Migrations 0030 to 0032 (feature 010, data-model.md): constraints, triggers, the seed and the schema scan.
const now = "2026-12-03T00:00:00.000Z";
type V = string | number | null;
const TABLES = [
  "webhook_source",
  "webhook_event",
  "sns_subscription",
  "engagement_event",
  "engagement_projection_cursor",
  "inbound_reply",
  "reply_analysis",
  "reply_extract",
  "optout_review",
  "reply_draft",
  "reply_draft_version",
  "reply_approval",
  "reply_send",
];
function insert(db: SqliteDatabase, table: string, row: Record<string, V>) {
  const cols = Object.keys(row);
  db.raw
    .prepare(`INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`)
    .run(...Object.values(row));
}
function update(
  db: SqliteDatabase,
  table: string,
  id: string,
  change: Record<string, V>,
  key = "id",
) {
  const cols = Object.keys(change);
  db.raw
    .prepare(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE ${key} = ?`)
    .run(...Object.values(change), id);
}
const fails = (fn: () => void, pattern: RegExp = /./) => expect(fn).toThrow(pattern);

const event = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "webhook_event", {
    id,
    source_id: "webhook-source-ses-events",
    delivery_id: `d-${id}`,
    received_at: now,
    verification: "verified",
    processing: "pending",
    raw_headers_json: "{}",
    raw_body: "{}",
    ...over,
  });
const reply = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "inbound_reply", {
    id,
    webhook_event_id: `we-${id}`,
    match_method: "none",
    from_address: "alex.interop@northvale-hie.example",
    from_hash: "h",
    from_other_address: 0,
    subject: "Re: a note",
    new_text: "Interested.",
    full_text: "Interested.",
    attachments: 0,
    auto_submitted: 0,
    hold: "none",
    unsubscribe_rule: "not_matched",
    unsubscribe_rule_version: "unsubscribe-rules-1",
    received_at: now,
    ...over,
  });

function fresh() {
  const db = new SqliteDatabase();
  migrate(db);
  db.transaction((tx) => seedReference(tx));
  insert(db, "account", {
    id: "a1",
    name: "Acme",
    name_normalised: "acme",
    created_at: now,
    updated_at: now,
  });
  event(db, "we-r1");
  reply(db, "r1");
  return db;
}

describe("schema", () => {
  it("registers every table and column in the column classification", () => {
    const db = fresh();
    for (const t of [...TABLES, "message", "email_optout"]) {
      const registered = Object.keys(COLUMN_CLASSIFICATION[t] ?? {});
      const actual = (db.raw.prepare(`PRAGMA table_info("${t}")`).all() as { name: string }[]).map(
        (c) => c.name,
      );
      expect(registered.sort(), t).toEqual(actual.sort());
    }
  });
  it("has no column that could hold a secret, a password, a token, a price or an amount", () => {
    const db = fresh();
    const banned = new Set(["secret", "password", "token", "price", "amount", "credential"]);
    for (const t of TABLES) {
      for (const { name } of db.raw.prepare(`PRAGMA table_info("${t}")`).all() as {
        name: string;
      }[]) {
        const tokens = name.split("_");
        if (tokens.includes("secret")) {
          expect(
            ["secret_ref", "previous_secret_ref", "previous_secret_until"],
            `${t}.${name}`,
          ).toContain(name);
          continue;
        }
        for (const token of tokens) expect(banned.has(token), `${t}.${name}`).toBe(false);
      }
    }
  });
  it("seeds the two SES sources disabled, and the buyer reply statement signal type", () => {
    const db = fresh();
    expect(
      db.raw
        .prepare("SELECT key, enabled, verification_mode FROM webhook_source ORDER BY key")
        .all(),
    ).toEqual([
      { key: "ses-events", enabled: 0, verification_mode: "sns" },
      { key: "ses-inbound", enabled: 0, verification_mode: "sns" },
    ]);
    expect(
      db.raw.prepare("SELECT category FROM signal_type WHERE key = 'buyer_reply_statement'").get(),
    ).toEqual({
      category: "I",
    });
  });
});

describe("webhooks", () => {
  it("needs a secret to enable an HMAC source and a topic to enable an SNS source", () => {
    const db = fresh();
    const src = (over: Record<string, V>) =>
      insert(db, "webhook_source", {
        id: `s-${Math.random()}`,
        key: "fake-events",
        source_type: "generic_events",
        verification_mode: "hmac_sha256",
        window_seconds: 300,
        max_body_bytes: 1024,
        enabled: 1,
        created_by: "u",
        created_at: now,
        updated_at: now,
        ...over,
      });
    fails(() => src({}), /CHECK/);
    fails(() => src({ secret_ref: "NOT_A_REF" }), /CHECK/);
    fails(() => src({ key: "Bad Key", secret_ref: "WEBHOOK_SECRET_FAKE" }), /CHECK/);
    src({ secret_ref: "WEBHOOK_SECRET_FAKE" });
    fails(() => update(db, "webhook_source", "webhook-source-ses-events", { enabled: 1 }), /CHECK/);
    update(db, "webhook_source", "webhook-source-ses-events", {
      enabled: 1,
      sns_topic_arns_json: '["arn:aws:sns:us-east-1:000000000000:ses-events"]',
    });
    fails(
      () =>
        update(db, "webhook_source", "webhook-source-ses-events", {
          verification_mode: "hmac_sha256",
        }),
      /never changes/,
    );
  });
  it("is unique per source and delivery id, keeps no content when blocked, and processes only verified deliveries", () => {
    const db = fresh();
    event(db, "e1");
    fails(() => event(db, "e2", { delivery_id: "d-e1" }), /UNIQUE/);
    fails(() => event(db, "e3", { verification: "blocked_phi" }), /CHECK/);
    event(db, "e4", { verification: "blocked_phi", raw_body: null, raw_headers_json: null });
    fails(() => event(db, "e5", { verification: "failed", processing: "processed" }), /CHECK/);
    event(db, "e6", { verification: "failed", processing: "ignored" });
    fails(() => update(db, "webhook_event", "e1", { verification: "failed" }), /never change/);
    update(db, "webhook_event", "e1", {
      processing: "processed",
      duplicate_count: 2,
      kind: "delivered",
    });
    update(db, "webhook_event", "e1", {
      raw_body: null,
      raw_headers_json: null,
      body_removed_at: now,
    });
    fails(() => update(db, "webhook_event", "e1", { raw_body: "{}" }), /only be removed/);
    fails(
      () => db.raw.prepare("DELETE FROM webhook_event WHERE id = 'e1'").run(),
      /cannot be deleted/,
    );
  });
  it("decides a subscription once", () => {
    const db = fresh();
    event(db, "e7");
    insert(db, "sns_subscription", {
      id: "sub1",
      source_id: "webhook-source-ses-events",
      topic_arn: "arn",
      webhook_event_id: "e7",
      status: "pending",
    });
    fails(() => update(db, "sns_subscription", "sub1", { status: "confirmed" }), /CHECK/);
    update(db, "sns_subscription", "sub1", {
      status: "confirmed",
      decided_by: "admin",
      decided_at: now,
    });
    fails(() => update(db, "sns_subscription", "sub1", { status: "refused" }), /final/);
  });
});

describe("engagement events and the 009 changes", () => {
  it("bounds strength, is unique per source and kind, and is append-only", () => {
    const db = fresh();
    const ev = (id: string, over: Record<string, V> = {}) =>
      insert(db, "engagement_event", {
        id,
        account_id: "a1",
        category: "first_party_digital",
        kind: "replied",
        strength: 90,
        reliable: 1,
        weights_version: "engagement-weights-1",
        source_type: "reply",
        source_ref: "r1",
        occurred_at: now,
        recorded_at: now,
        ...over,
      });
    ev("g1");
    fails(() => ev("g2"), /UNIQUE/);
    ev("g3", { kind: "auto_replied", strength: 0 });
    fails(() => ev("g4", { source_ref: "r2", strength: 101 }), /CHECK/);
    fails(() => ev("g5", { source_ref: "r2", category: "intent" }), /CHECK/);
    fails(() => update(db, "engagement_event", "g1", { strength: 1 }), /never changes/);
    fails(() => db.raw.prepare("DELETE FROM engagement_event").run(), /cannot be deleted/);
  });
  it("accepts `reply` as an opt-out source and keeps the opt-out append-only after the rebuild", () => {
    const db = fresh();
    insert(db, "contact", { id: "ct1", created_at: now, updated_at: now });
    insert(db, "email_optout", {
      id: "o1",
      contact_id: "ct1",
      email_hash: "h",
      kind: "unsubscribe",
      source: "reply",
      recorded_at: now,
    });
    fails(
      () =>
        insert(db, "email_optout", {
          id: "o2",
          contact_id: "ct1",
          email_hash: "h",
          kind: "unsubscribe",
          source: "carrier_pigeon",
          recorded_at: now,
        }),
      /CHECK/,
    );
    fails(
      () => db.raw.prepare("UPDATE email_optout SET kind = 'complaint'").run(),
      /never changes/,
    );
    fails(() => db.raw.prepare("DELETE FROM email_optout").run(), /cannot be deleted/);
    expect(
      db.raw
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'email_optout' ORDER BY name",
        )
        .all(),
    ).toEqual([
      { name: "email_optout_contact" },
      { name: "email_optout_hash" },
      { name: "sqlite_autoindex_email_optout_1" },
    ]);
  });
});

describe("replies", () => {
  it("keeps no text on a held reply, keeps its match, and only removes text", () => {
    const db = fresh();
    event(db, "we-r2");
    fails(() => reply(db, "r2", { hold: "held_phi" }), /CHECK/);
    reply(db, "r2", { hold: "held_phi", new_text: null, full_text: null, subject: null });
    fails(() => update(db, "inbound_reply", "r1", { hold: "held_phi" }), /never changes/);
    update(db, "inbound_reply", "r1", {
      new_text: null,
      full_text: null,
      subject: null,
      from_address: null,
      body_removed_at: now,
    });
    fails(() => update(db, "inbound_reply", "r1", { new_text: "back" }), /only be removed/);
    fails(() => db.raw.prepare("DELETE FROM inbound_reply").run(), /cannot be deleted/);
  });
  it("records analyses append-only, needs an invocation for the assistant and a person for an operator", () => {
    const db = fresh();
    const a = (id: string, over: Record<string, V>) =>
      insert(db, "reply_analysis", {
        id,
        reply_id: "r1",
        source: "operator",
        category: "interested",
        injection_suspected: 0,
        set_by: "u1",
        created_at: now,
        ...over,
      });
    a("an1", {});
    fails(() => a("an2", { source: "assistant", set_by: null }), /CHECK/);
    fails(() => a("an3", { set_by: null }), /CHECK/);
    fails(() => a("an4", { category: "qualified" }), /CHECK/);
    fails(() => update(db, "reply_analysis", "an1", { category: "other" }), /never changes/);
  });
  it("decides an extract once, and a confirmed one needs its signal", () => {
    const db = fresh();
    insert(db, "reply_analysis", {
      id: "an1",
      reply_id: "r1",
      source: "operator",
      category: "interested",
      injection_suspected: 0,
      set_by: "u1",
      created_at: now,
    });
    insert(db, "reply_extract", {
      id: "x1",
      analysis_id: "an1",
      reply_id: "r1",
      kind: "owner",
      text: "Sam owns it",
      quote: "Sam owns it",
      status: "suggested",
    });
    fails(
      () =>
        update(db, "reply_extract", "x1", {
          status: "confirmed",
          decided_by: "u1",
          decided_at: now,
        }),
      /CHECK/,
    );
    update(db, "reply_extract", "x1", {
      status: "rejected",
      decided_by: "u1",
      decided_at: now,
      reason: "Not said",
    });
    fails(
      () => update(db, "reply_extract", "x1", { status: "suggested", decided_by: null }),
      /final|CHECK/,
    );
    fails(() => update(db, "reply_extract", "x1", { quote: "changed" }), /never changes/);
  });
  it("keeps one open draft per reply, makes finished drafts final, and keeps versions, approvals and sends", () => {
    const db = fresh();
    const d = (id: string, over: Record<string, V> = {}) =>
      insert(db, "reply_draft", {
        id,
        reply_id: "r1",
        current_version_no: 1,
        state: "draft",
        lock_no: 1,
        created_by: "u1",
        created_at: now,
        updated_at: now,
        ...over,
      });
    d("d1");
    fails(() => d("d2"), /UNIQUE/);
    insert(db, "reply_draft_version", {
      id: "v1",
      draft_id: "d1",
      version_no: 1,
      statements_json: "[]",
      text_hash: "h",
      findings_json: "[]",
      source: "human",
      created_by: "u1",
      created_at: now,
    });
    fails(
      () =>
        insert(db, "reply_draft_version", {
          id: "v2",
          draft_id: "d1",
          version_no: 2,
          statements_json: "[]",
          text_hash: "h",
          findings_json: "[]",
          source: "assistant",
          created_by: "u1",
          created_at: now,
        }),
      /CHECK/,
    );
    insert(db, "reply_approval", {
      id: "ap1",
      draft_id: "d1",
      version_no: 1,
      text_hash: "h",
      approver_id: "u2",
      approved_at: now,
    });
    fails(
      () =>
        insert(db, "reply_approval", {
          id: "ap2",
          draft_id: "d1",
          version_no: 1,
          text_hash: "h",
          approver_id: "u3",
          approved_at: now,
        }),
      /UNIQUE/,
    );
    insert(db, "reply_send", {
      id: "s1",
      draft_id: "d1",
      version_no: 1,
      attempt_no: 1,
      outcome: "sent",
      provider: "fake",
      started_at: now,
      finished_at: now,
    });
    fails(
      () =>
        insert(db, "reply_send", {
          id: "s2",
          draft_id: "d1",
          version_no: 1,
          attempt_no: 1,
          outcome: "sent",
          provider: "fake",
          started_at: now,
          finished_at: now,
        }),
      /UNIQUE/,
    );
    update(db, "reply_draft", "d1", { state: "sent" });
    fails(() => update(db, "reply_draft", "d1", { state: "draft" }), /final/);
    d("d3");
    for (const t of ["reply_draft_version", "reply_approval", "reply_send"]) {
      fails(() => db.raw.prepare(`UPDATE ${t} SET id = id`).run(), /never changes/);
      fails(() => db.raw.prepare(`DELETE FROM ${t}`).run(), /cannot be deleted/);
    }
  });
});
