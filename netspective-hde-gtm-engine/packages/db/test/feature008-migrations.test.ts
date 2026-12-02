import { describe, expect, it } from "vitest";
import { migrate, SqliteDatabase } from "../src/index.js";
import { COLUMN_CLASSIFICATION } from "../src/classification.js";

// Migrations 0025 and 0026 (feature 008, data-model.md): constraints, triggers, the seed and the schema scan.
const now = "2026-12-02T00:00:00.000Z";
type V = string | number | null;
const TABLES = [
  "qualification",
  "problem_statement",
  "qualification_evidence",
  "qualification_evidence_flag",
  "qualification_fact",
  "qualification_fact_version",
  "qualification_fact_evidence",
  "sql_rule",
  "qualification_evaluation",
  "qualification_assessment",
  "qualification_outcome",
  "scoping_call",
  "scope_request",
  "scope_request_revision",
];
const APPEND_ONLY = [
  "problem_statement",
  "qualification_evidence",
  "qualification_evidence_flag",
  "qualification_fact_version",
  "qualification_evaluation",
  "qualification_outcome",
  "scoping_call",
  "scope_request_revision",
];

function insert(db: SqliteDatabase, table: string, row: Record<string, V>) {
  const cols = Object.keys(row);
  db.raw
    .prepare(`INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`)
    .run(...Object.values(row));
}
function update(db: SqliteDatabase, table: string, id: string, change: Record<string, V>) {
  const cols = Object.keys(change);
  db.raw
    .prepare(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
    .run(...Object.values(change), id);
}
const fails = (fn: () => void, pattern: RegExp = /./) => expect(fn).toThrow(pattern);
const remove = (db: SqliteDatabase, table: string, id: string) => () =>
  db.raw.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);

function fresh() {
  const db = new SqliteDatabase();
  migrate(db);
  insert(db, "account", {
    id: "a1",
    name: "Acme",
    name_normalised: "acme",
    created_at: now,
    updated_at: now,
  });
  insert(db, "contact", { id: "c1", created_at: now, updated_at: now });
  insert(db, "engagement_offer", {
    id: "o1",
    number: 1,
    key: "k1",
    latest_version_no: 1,
    lock_no: 1,
    created_at: now,
  });
  for (const n of ["1", "2"]) {
    insert(db, "offer_request", {
      id: `q${n}`,
      offer_id: "o1",
      form_slug: "k1",
      kind: "intake",
      email_hash: "eh",
      submitted_at: now,
    });
    insert(db, "intake_submission", {
      id: `i${n}`,
      request_id: `q${n}`,
      offer_id: "o1",
      kind: "offer_1",
      schema_version: 1,
      payload_json: "{}",
      classification: "non_phi",
      submitted_at: now,
    });
    insert(db, "workshop", {
      id: `w${n}`,
      request_id: `q${n}`,
      offer_id: "o1",
      intake_id: `i${n}`,
      account_id: "a1",
      contact_id: "c1",
      state: "requested",
      duration_minutes: 45,
      lock_no: 1,
      created_by: "u1",
      created_at: now,
      updated_at: now,
    });
  }
  return db;
}

const qualification = (db: SqliteDatabase, id = "ql1", workshop = "w1") =>
  insert(db, "qualification", {
    id,
    workshop_id: workshop,
    account_id: "a1",
    contact_id: "c1",
    offer_id: "o1",
    created_by: "u1",
    created_at: now,
  });
const fact = (db: SqliteDatabase, id: string, dimension: string, over: Record<string, V> = {}) =>
  insert(db, "qualification_fact", {
    id,
    qualification_id: "ql1",
    dimension,
    status: "unknown",
    current_version_no: 1,
    lock_no: 1,
    updated_at: now,
    ...over,
  });
const version = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "qualification_fact_version", {
    id,
    fact_id: "f1",
    version_no: 1,
    status: "unknown",
    recorded_by: "u1",
    recorded_at: now,
    ...over,
  });
const evidence = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "qualification_evidence", {
    id,
    qualification_id: "ql1",
    kind: "note",
    note: "The buyer said they own the budget",
    source: "call",
    stated_by_label: "Buyer lead",
    buyer_side: 1,
    occurred_on: "2026-12-01",
    recorded_by: "u1",
    recorded_at: now,
    ...over,
  });
const evaluation = (db: SqliteDatabase, id = "ev1", over: Record<string, V> = {}) =>
  insert(db, "qualification_evaluation", {
    id,
    qualification_id: "ql1",
    rule_id: "sql-rule-v1",
    rule_version_no: 1,
    offer_key: "k1",
    sql_met: 0,
    conditions_json: "[]",
    facts_read_json: "[]",
    trigger: "fact_change",
    evaluated_by: "u1",
    evaluated_at: now,
    ...over,
  });
const outcome = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "qualification_outcome", {
    id,
    qualification_id: "ql1",
    outcome: "not_qualified",
    reason_key: "no_clear_owner",
    evaluation_id: "ev1",
    sql_met: 0,
    recorded_by: "u1",
    recorded_at: now,
    ...over,
  });
const withQualification = () => {
  const db = fresh();
  qualification(db);
  return db;
};
const withFact = (dimension = "funding_path") => {
  const db = withQualification();
  fact(db, "f1", dimension);
  return db;
};

function paidType(db: SqliteDatabase) {
  insert(db, "paid_engagement_type", {
    key: "sender_readiness_sprint",
    name: "Sender Readiness Sprint",
    scope_json: "{}",
    status: "active",
  });
}
const scopeRequest = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "scope_request", {
    id,
    qualification_id: "ql1",
    workshop_id: "w1",
    account_id: "a1",
    offer_id: "o1",
    engagement_type_key: "sender_readiness_sprint",
    state: "requested",
    current_revision_no: 1,
    lock_no: 1,
    created_by: "u1",
    created_at: now,
    ...over,
  });
const revision = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "scope_request_revision", {
    id,
    scope_request_id: "s1",
    revision_no: 1,
    formats_json: '["HL7 v2"]',
    sources_json: '["Source system A"]',
    senders_json: '["Sender A"]',
    use_case: "Onboard senders faster",
    environment: "test environment",
    evaluation_id: "ev1",
    edited_by: "u1",
    edited_at: now,
    ...over,
  });

describe("schema", () => {
  it("creates every table", () => {
    const db = fresh();
    const names = (
      db.raw.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as {
        name: string;
      }[]
    ).map((t) => t.name);
    for (const t of TABLES) expect(names).toContain(t);
  });
  it("registers every table and column in the column classification", () => {
    const db = fresh();
    for (const t of TABLES) {
      const registered = Object.keys(COLUMN_CLASSIFICATION[t] ?? {});
      const actual = (db.raw.prepare(`PRAGMA table_info("${t}")`).all() as { name: string }[]).map(
        (c) => c.name,
      );
      expect(registered.sort(), t).toEqual(actual.sort());
    }
  });
  it("has no column that could hold a price, staffing, service level, warranty or credential", () => {
    const db = fresh();
    const banned = new Set([
      "price",
      "fee",
      "rate",
      "cost",
      "amount",
      "currency",
      "discount",
      "staffing",
      "headcount",
      "fte",
      "sla",
      "warranty",
      "guarantee",
      "password",
      "secret",
      "credential",
      "email",
      "phone",
    ]);
    for (const t of TABLES) {
      const cols = (db.raw.prepare(`PRAGMA table_info("${t}")`).all() as { name: string }[]).map(
        (c) => c.name,
      );
      expect(cols.length, t).toBeGreaterThan(0);
      for (const c of cols) {
        for (const token of c.split("_")) expect(banned.has(token), `${t}.${c}`).toBe(false);
      }
    }
  });
  it("seeds rule set version 1 approved by the seed, not by its proposer", () => {
    const db = fresh();
    const row = db.raw.prepare("SELECT * FROM sql_rule WHERE version_no = 1").get() as Record<
      string,
      V
    >;
    expect(row.status).toBe("approved");
    expect(row.proposed_by).toBe("system");
    expect(row.approved_by).toBe("system:seed");
    expect(JSON.parse(row.content_json as string)).toEqual({
      offers: {
        "offer-1": {
          conditions: ["economic_buyer_named_confirmed", "funding_confirmed_in_session"],
        },
        "offer-6": {
          conditions: [
            "pilot_owner_named_confirmed",
            "economic_buyer_named_confirmed",
            "budget_owner_named_confirmed",
          ],
        },
      },
    });
  });
});

describe("qualification", () => {
  it("is one per workshop and never changes or goes away", () => {
    const db = withQualification();
    fails(() => qualification(db, "ql2", "w1"), /UNIQUE/);
    qualification(db, "ql2", "w2");
    fails(() => update(db, "qualification", "ql1", { contact_id: "c1" }), /never changes/);
    fails(remove(db, "qualification", "ql1"), /cannot be deleted/);
  });
});

describe("append-only tables", () => {
  it("refuse UPDATE and DELETE", () => {
    const db = withFact();
    insert(db, "problem_statement", {
      id: "p1",
      qualification_id: "ql1",
      revision_no: 1,
      statement: "Sender onboarding takes weeks",
      recorded_by: "u1",
      recorded_at: now,
    });
    evidence(db, "e1");
    insert(db, "qualification_evidence_flag", {
      id: "fl1",
      evidence_id: "e1",
      reason: "Contradicted later",
      flagged_by: "u1",
      flagged_at: now,
    });
    version(db, "v1");
    insert(db, "qualification_fact_evidence", { fact_version_id: "v1", evidence_id: "e1" });
    evaluation(db);
    outcome(db, "o1x");
    insert(db, "scoping_call", {
      id: "sc1",
      qualification_id: "ql1",
      called_on: "2026-12-03",
      attendees: "Lead, buyer lead",
      recorded_by: "u1",
      recorded_at: now,
    });
    paidType(db);
    scopeRequest(db, "s1");
    revision(db, "r1");
    const ids: Record<string, string> = {
      problem_statement: "p1",
      qualification_evidence: "e1",
      qualification_evidence_flag: "fl1",
      qualification_fact_version: "v1",
      qualification_evaluation: "ev1",
      qualification_outcome: "o1x",
      scoping_call: "sc1",
      scope_request_revision: "r1",
    };
    for (const t of APPEND_ONLY) {
      const id = ids[t]!;
      fails(() => db.raw.prepare(`UPDATE ${t} SET id = id WHERE id = ?`).run(id), /./);
      fails(remove(db, t, id), /./);
    }
    fails(
      () =>
        db.raw.prepare("UPDATE qualification_fact_evidence SET evidence_id = evidence_id").run(),
      /never changes/,
    );
    fails(
      () => db.raw.prepare("DELETE FROM qualification_fact_evidence").run(),
      /cannot be deleted/,
    );
  });
});

describe("qualification_fact", () => {
  it("is one per dimension, and only the funding path may be none", () => {
    const db = withQualification();
    fact(db, "f1", "funding_path");
    fails(() => fact(db, "f2", "funding_path"), /UNIQUE/);
    fails(() => fact(db, "f3", "price"), /CHECK/);
    fails(() => fact(db, "f4", "problem", { status: "none" }), /CHECK/);
    fact(db, "f5", "budget_owner");
    update(db, "qualification_fact", "f1", { status: "none", current_version_no: 2, lock_no: 2 });
  });
  it("never changes id, qualification or dimension and is never deleted", () => {
    const db = withFact("problem");
    fails(() => update(db, "qualification_fact", "f1", { dimension: "impact" }), /never changes/);
    fails(() => update(db, "qualification_fact", "f1", { qualification_id: "x" }), /never changes/);
    fails(remove(db, "qualification_fact", "f1"), /never deleted/);
  });
});

describe("qualification_fact_version", () => {
  it("requires source and date for confirmed and none, a basis for hypothesised, no value for unknown", () => {
    const db = withFact();
    fails(() => version(db, "v1", { status: "confirmed" }), /CHECK/);
    fails(() => version(db, "v1", { status: "confirmed", source: "call" }), /CHECK/);
    fails(() => version(db, "v1", { status: "none", source: "call" }), /CHECK/);
    fails(() => version(db, "v1", { status: "hypothesised" }), /CHECK/);
    fails(() => version(db, "v1", { status: "unknown", value_json: "{}" }), /CHECK/);
    version(db, "v1", { status: "hypothesised", basis: "Seen on a public page" });
    version(db, "v2", {
      version_no: 2,
      status: "confirmed",
      source: "call",
      occurred_on: "2026-12-01",
      value_json: '{"category":"grant"}',
      change_reason: "Confirmed on the call",
    });
  });
  it("is one row per fact and version number", () => {
    const db = withFact();
    version(db, "v1");
    fails(() => version(db, "v1b", { version_no: 1 }), /UNIQUE/);
    version(db, "v2", { version_no: 2 });
  });
  it("refuses a none version on a fact that is not the funding path", () => {
    const db = withFact("problem");
    fails(
      () => version(db, "v1", { status: "none", source: "call", occurred_on: "2026-12-01" }),
      /funding path only/,
    );
  });
});

describe("qualification_evidence", () => {
  it("is a record or a note, each with its own required columns", () => {
    const db = withQualification();
    insert(db, "evidence_reference", {
      id: "er1",
      account_id: "a1",
      topic: "economic_buyer_confirmation",
      what: "Seen",
      where_ref: "page",
      observed_at: now,
      recorded_at: now,
      status: "observed",
    });
    insert(db, "qualification_evidence", {
      id: "e1",
      qualification_id: "ql1",
      kind: "record",
      evidence_ref_id: "er1",
      recorded_by: "u1",
      recorded_at: now,
    });
    fails(
      () =>
        insert(db, "qualification_evidence", {
          id: "e2",
          qualification_id: "ql1",
          kind: "record",
          recorded_by: "u1",
          recorded_at: now,
        }),
      /CHECK/,
    );
    fails(
      () =>
        insert(db, "qualification_evidence", {
          id: "e3",
          qualification_id: "ql1",
          kind: "record",
          evidence_ref_id: "er1",
          note: "extra",
          recorded_by: "u1",
          recorded_at: now,
        }),
      /CHECK/,
    );
    evidence(db, "e4");
    fails(() => evidence(db, "e5", { buyer_side: null }), /CHECK/);
    fails(() => evidence(db, "e6", { stated_by_label: null }), /CHECK/);
    fails(() => evidence(db, "e7", { evidence_ref_id: "er1" }), /CHECK/);
    fails(() => evidence(db, "e8", { note: "x".repeat(501) }), /CHECK/);
  });
});

describe("sql_rule", () => {
  const rule = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
    insert(db, "sql_rule", {
      id,
      version_no: 2,
      content_json: '{"offers":{}}',
      rationale: "A reviewed change",
      status: "proposed",
      proposed_by: "u1",
      proposed_at: now,
      ...over,
    });
  it("needs approval by someone other than the proposer", () => {
    const db = fresh();
    fails(
      () => rule(db, "r2", { status: "approved", approved_by: "u1", approved_at: now }),
      /CHECK/,
    );
    fails(() => rule(db, "r2", { status: "approved" }), /CHECK/);
    fails(() => rule(db, "r2", { rationale: "short" }), /CHECK/);
    rule(db, "r2");
    fails(() => rule(db, "r3"), /UNIQUE/);
    update(db, "sql_rule", "r2", { status: "approved", approved_by: "u2", approved_at: now });
  });
  it("is fixed once approved and never deleted", () => {
    const db = fresh();
    rule(db, "r2");
    fails(() => update(db, "sql_rule", "r2", { rationale: "A different reason" }), /never changes/);
    update(db, "sql_rule", "r2", { status: "approved", approved_by: "u2", approved_at: now });
    fails(() => update(db, "sql_rule", "r2", { approved_by: "u3" }), /never changes/);
    fails(remove(db, "sql_rule", "sql-rule-v1"), /cannot be deleted/);
  });
});

describe("qualification_assessment", () => {
  const draft = (db: SqliteDatabase, over: Record<string, V> = {}) => {
    insert(db, "prompt_version", {
      id: "pv1",
      name: "qualification-assessment",
      version: "1.0.0",
      template_hash: "h",
      output_schema_id: "qualification-assessment",
      output_schema_version: "1.0.0",
      status: "approved",
    });
    insert(db, "ai_invocation", {
      id: "ai1",
      occurred_at: now,
      provider: "fake",
      model: "fake",
      task: "interpretation",
      prompt_version_id: "pv1",
      schema_version: "1.0.0",
      context_type: "other",
      attempt: 1,
      input_tokens: 1,
      output_tokens: 1,
      cost_micros: 1,
      latency_ms: 1,
      validation_result: "valid",
      outcome: "completed",
      actor_type: "ai",
    });
    insert(db, "qualification_assessment", {
      id: "as1",
      qualification_id: "ql1",
      evaluation_id: "ev1",
      verdict: "defer",
      content_json: "{}",
      rule_conflict: 0,
      injection_flagged: 0,
      ai_invocation_id: "ai1",
      model: "fake",
      prompt_version: "1.0.0",
      schema_version: "1.0.0",
      confidence: "low",
      rationale: "Not enough evidence",
      created_by: "u1",
      created_at: now,
      ...over,
    });
  };
  it("may be reviewed once and nothing else about it changes", () => {
    const db = withQualification();
    evaluation(db);
    draft(db);
    fails(
      () => update(db, "qualification_assessment", "as1", { verdict: "qualified" }),
      /never changes/,
    );
    fails(
      () => update(db, "qualification_assessment", "as1", { review_status: "accepted" }),
      /CHECK/,
    );
    update(db, "qualification_assessment", "as1", {
      review_status: "accepted",
      accepted_dimensions_json: '["impact"]',
      reviewed_by: "u1",
      reviewed_at: now,
    });
    fails(
      () =>
        update(db, "qualification_assessment", "as1", {
          review_status: "dismissed",
          reviewed_by: "u2",
        }),
      /reviewed once/,
    );
    fails(remove(db, "qualification_assessment", "as1"), /cannot be deleted/);
  });
});

describe("qualification_outcome", () => {
  it("allows qualified only when the rules were met, and then with no reason", () => {
    const db = withQualification();
    evaluation(db);
    fails(() => outcome(db, "o1", { outcome: "qualified", reason_key: null }), /CHECK/);
    fails(() => outcome(db, "o1", { outcome: "qualified", sql_met: 1 }), /CHECK/);
    outcome(db, "o1", { outcome: "qualified", reason_key: null, sql_met: 1 });
  });
  it("needs a reason for not qualified and defer, notes for other, and a date only on defer", () => {
    const db = withQualification();
    evaluation(db);
    fails(() => outcome(db, "o1", { reason_key: null }), /CHECK/);
    fails(() => outcome(db, "o1", { reason_key: "other" }), /CHECK/);
    fails(() => outcome(db, "o1", { reason_key: "made_up" }), /CHECK/);
    fails(() => outcome(db, "o1", { revisit_on: "2027-01-05" }), /CHECK/);
    outcome(db, "o1", { reason_key: "other", notes: "Buyer is on leave" });
    outcome(db, "o2", {
      outcome: "defer",
      reason_key: "timing_not_established",
      revisit_on: "2027-01-05",
    });
  });
});

describe("scope_request", () => {
  it("allows one open request per qualification and any number of withdrawn ones", () => {
    const db = withQualification();
    evaluation(db);
    paidType(db);
    scopeRequest(db, "s1");
    fails(() => scopeRequest(db, "s2"), /UNIQUE/);
    update(db, "scope_request", "s1", {
      state: "withdrawn",
      withdrawn_by: "u1",
      withdrawn_at: now,
      withdraw_reason: "Buyer changed plans",
    });
    scopeRequest(db, "s2");
    scopeRequest(db, "s3", {
      state: "withdrawn",
      withdrawn_by: "u1",
      withdrawn_at: now,
      withdraw_reason: "Replaced",
    });
  });
  it("sets the withdrawn columns exactly when withdrawn, and a withdrawn request is final", () => {
    const db = withQualification();
    paidType(db);
    fails(() => scopeRequest(db, "s1", { state: "withdrawn" }), /CHECK/);
    fails(() => scopeRequest(db, "s1", { withdraw_reason: "Early" }), /CHECK/);
    scopeRequest(db, "s1");
    update(db, "scope_request", "s1", {
      state: "withdrawn",
      withdrawn_by: "u1",
      withdrawn_at: now,
      withdraw_reason: "Buyer changed plans",
    });
    fails(() => update(db, "scope_request", "s1", { lock_no: 2 }), /final/);
    fails(remove(db, "scope_request", "s1"), /cannot be deleted/);
  });
  it("fixes the link columns", () => {
    const db = withQualification();
    paidType(db);
    scopeRequest(db, "s1");
    for (const col of ["qualification_id", "workshop_id", "account_id", "offer_id"]) {
      fails(() => update(db, "scope_request", "s1", { [col]: "x" }), /never changes/);
    }
    update(db, "scope_request", "s1", { current_revision_no: 2, lock_no: 2 });
  });
});

describe("scope_request_revision", () => {
  it("limits the lists and needs a reason after the first revision", () => {
    const db = withQualification();
    evaluation(db);
    paidType(db);
    scopeRequest(db, "s1");
    revision(db, "r1");
    fails(() => revision(db, "r2", { revision_no: 2 }), /CHECK/);
    revision(db, "r2", { revision_no: 2, change_reason: "Source added" });
    const many = (n: number) => JSON.stringify(Array.from({ length: n }, (_, i) => `item ${i}`));
    fails(
      () => revision(db, "r3", { revision_no: 3, change_reason: "x1x", formats_json: many(13) }),
      /CHECK/,
    );
    fails(
      () => revision(db, "r3", { revision_no: 3, change_reason: "x1x", sources_json: many(9) }),
      /CHECK/,
    );
    fails(
      () => revision(db, "r3", { revision_no: 3, change_reason: "x1x", senders_json: many(21) }),
      /CHECK/,
    );
    fails(
      () => revision(db, "r3", { revision_no: 3, change_reason: "x1x", use_case: "u".repeat(301) }),
      /CHECK/,
    );
    fails(
      () =>
        revision(db, "r3", { revision_no: 3, change_reason: "x1x", environment: "e".repeat(121) }),
      /CHECK/,
    );
  });
});
