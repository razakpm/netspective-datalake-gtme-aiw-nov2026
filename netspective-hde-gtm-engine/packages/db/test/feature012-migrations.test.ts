import { describe, expect, it } from "vitest";
import { migrate, seedReference, SqliteDatabase } from "../src/index.js";
import { COLUMN_CLASSIFICATION } from "../src/classification.js";

// Migration 0034 (feature 012 task T005, data-model.md): constraints, triggers, views and the schema scan.
const now = "2026-12-04T09:00:00.000Z";
type V = string | number | null;
const TABLES = [
  "opportunity",
  "opportunity_stage_history",
  "opportunity_value",
  "outcome",
  "feedback",
  "qualification_event",
  "opportunity_cursor",
  "crm_link",
  "crm_push",
  "experiment",
  "experiment_revision",
  "experiment_cohort_member",
  "experiment_observation",
  "experiment_decision",
  "analytics_fact",
  "analytics_account",
  "analytics_cursor",
  "kpi_target",
  "saved_report",
];
const APPEND_ONLY = [
  "opportunity_stage_history",
  "opportunity_value",
  "outcome",
  "feedback",
  "qualification_event",
  "experiment_revision",
  "experiment_observation",
  "experiment_decision",
  "analytics_fact",
  "kpi_target",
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

const opp = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "opportunity", {
    id,
    account_id: "a1",
    stage: "target_identified",
    state: "open",
    flags_json: "[]",
    opened_by: "system",
    created_at: now,
    updated_at: now,
    ...over,
  });
const history = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "opportunity_stage_history", {
    id,
    opportunity_id: "o1",
    from_stage: null,
    to_stage: "target_identified",
    mode: "auto",
    actor_type: "system",
    source_event_id: `ev-${id}`,
    occurred_at: now,
    recorded_at: now,
    ...over,
  });
const outcome = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "outcome", {
    id,
    opportunity_id: "o1",
    result: "lost",
    reason_code: "timing",
    hypotheses_json: "[]",
    recorded_by: "u1",
    recorded_at: now,
    ...over,
  });
const experiment = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "experiment", {
    id,
    key: `k-${id}`,
    name: "Offer 1 validation",
    hypothesis: "A hypothesis.",
    design_json: "{}",
    pass_bar_json: "{}",
    state: "draft",
    version_no: 1,
    created_by: "u1",
    created_at: now,
    updated_at: now,
    ...over,
  });
const decision = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "experiment_decision", {
    id,
    experiment_id: "e1",
    decision: "fail",
    rationale: "Four of five sessions were held.",
    counts_json: JSON.stringify({ criteria: [{ key: "sessions_held", state: "not_met" }] }),
    decided_by: "u1",
    decided_at: now,
    ...over,
  });
const fact = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "analytics_fact", {
    id,
    kind: "offer_requested",
    account_id: "a1",
    offer_key: "offer-1",
    subject_id: "r1",
    occurred_at: now,
    source_event_id: `ev-${id}`,
    details_json: "{}",
    ingested_at: now,
    ...over,
  });

function fresh() {
  const db = new SqliteDatabase();
  migrate(db);
  db.transaction((tx) => seedReference(tx));
  for (const id of ["a1", "a2"]) {
    insert(db, "account", { id, name: id, name_normalised: id, created_at: now, updated_at: now });
  }
  opp(db, "o1");
  experiment(db, "e1");
  return db;
}

describe("schema", () => {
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
  it("classifies the amount and currency as confidential commercial, everything else as operational", () => {
    for (const t of TABLES) {
      for (const [col, cls] of Object.entries(COLUMN_CLASSIFICATION[t] ?? {})) {
        const commercial = t === "opportunity_value" && ["amount_minor", "currency"].includes(col);
        expect(cls, `${t}.${col}`).toBe(
          commercial ? "confidential_commercial" : "sensitive_operational_metadata",
        );
      }
    }
  });
  it("has no column that could hold a price, budget, forecast, probability, secret or token", () => {
    const db = fresh();
    const banned = new Set([
      "password",
      "secret",
      "token",
      "price",
      "budget",
      "probability",
      "forecast",
      "weighted",
      "amount",
    ]);
    for (const t of TABLES) {
      for (const { name } of db.raw.prepare(`PRAGMA table_info("${t}")`).all() as {
        name: string;
      }[]) {
        const tokens = name.split("_");
        if (t === "opportunity_value" && name === "amount_minor") continue;
        for (const token of tokens) expect(banned.has(token), `${t}.${name}`).toBe(false);
      }
    }
  });
  it("seeds the two cursors, with go-live recorded on the opportunity cursor", () => {
    const db = fresh();
    expect(db.raw.prepare("SELECT name, last_event_id FROM opportunity_cursor").all()).toEqual([
      { name: "outbox", last_event_id: "" },
    ]);
    expect(db.raw.prepare("SELECT name, last_event_id FROM analytics_cursor").all()).toEqual([
      { name: "outbox", last_event_id: "" },
    ]);
    const live = db.raw.prepare("SELECT go_live_at FROM opportunity_cursor").get() as {
      go_live_at: string;
    };
    expect(live.go_live_at).toMatch(/^\d{4}-\d\d-\d\dT/);
  });
  it("keeps the four views reading only the ledger and the account table", () => {
    const db = fresh();
    const views = db.raw
      .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'view' ORDER BY name")
      .all() as { name: string; sql: string }[];
    expect(views.map((v) => v.name)).toEqual([
      "v_funnel_offer1",
      "v_funnel_offer5",
      "v_funnel_offer6",
      "v_pipeline_stage",
    ]);
    for (const v of views) {
      const sources = [...v.sql.matchAll(/\b(?:FROM|JOIN)\s+([a-z_]+)/gi)].map((m) => m[1]);
      for (const s of sources) {
        expect(["analytics_fact", "analytics_account"], `${v.name} reads ${s}`).toContain(s);
      }
    }
  });
});

describe("opportunity", () => {
  it("allows one open opportunity per account and any number of closed ones", () => {
    const db = fresh();
    fails(() => opp(db, "o2"), /UNIQUE/);
    opp(db, "o3", { account_id: "a2" });
    update(db, "opportunity", "o1", {
      stage: "lost",
      state: "closed",
      closed_at: now,
      updated_at: now,
    });
    opp(db, "o4", { previous_id: "o1" });
  });
  it.each([
    [{ stage: "negotiation" }],
    [{ state: "paused" }],
    [{ state: "closed" }],
    [{ stage: "won" }],
    [{ stage: "won", state: "closed" }],
    [{ closed_at: now }],
    [{ flags_json: "not json" }],
    [{ flags_json: "{}" }],
    [{ flags_json: JSON.stringify(["hot"]) }],
    [{ account_id: "missing" }],
  ] as [Record<string, V>][])("refuses %j", (over) => {
    fails(() => opp(fresh(), "x", { account_id: "a2", ...over }), /CHECK|constraint|FOREIGN|flag/);
  });
  it("lets only the movable columns change, never deletes, and keeps a closed row final", () => {
    const db = fresh();
    for (const change of [
      { account_id: "a2" } as Record<string, V>,
      { opened_by: "u1" },
      { created_at: "2027-01-01T00:00:00.000Z" },
      { previous_id: "o1" },
    ]) {
      fails(() => update(db, "opportunity", "o1", change), /may change|never changes/);
    }
    update(db, "opportunity", "o1", {
      stage: "researched",
      offer_key: "offer-1",
      paid_type_key: "p1",
      owner_user_id: "u1",
      flags_json: JSON.stringify(["trigger_corrected"]),
      updated_at: now,
    });
    fails(
      () => db.raw.prepare("DELETE FROM opportunity WHERE id = 'o1'").run(),
      /cannot be deleted/,
    );
    update(db, "opportunity", "o1", {
      stage: "deferred",
      state: "closed",
      closed_at: now,
      updated_at: now,
    });
    fails(() => update(db, "opportunity", "o1", { stage: "scoping" }), /final/);
    fails(() => update(db, "opportunity", "o1", { owner_user_id: "u2" }), /final/);
  });
});

describe("opportunity_stage_history", () => {
  it("keeps one entry per opportunity, source event and stage", () => {
    const db = fresh();
    history(db, "h1");
    fails(() => history(db, "h2", { source_event_id: "ev-h1" }), /UNIQUE/);
    history(db, "h3", { source_event_id: "ev-h1", to_stage: "researched", mode: "inferred" });
  });
  it("needs a human and a reason for a manual move, and a system actor and event otherwise", () => {
    const db = fresh();
    fails(
      () => history(db, "h1", { mode: "manual", actor_type: "system", source_event_id: null }),
      /CHECK/,
    );
    fails(
      () =>
        history(db, "h1", {
          mode: "manual",
          actor_type: "human",
          actor_id: "u1",
          source_event_id: null,
        }),
      /CHECK/,
    );
    history(db, "h1", {
      mode: "manual",
      actor_type: "human",
      actor_id: "u1",
      reason_code: "correction",
      source_event_id: null,
    });
    fails(() => history(db, "h2", { source_event_id: null }), /CHECK/);
    fails(() => history(db, "h2", { actor_type: "human", actor_id: "u1" }), /CHECK/);
    fails(() => history(db, "h2", { mode: "guess" }), /CHECK/);
    fails(() => history(db, "h2", { to_stage: "nope" }), /CHECK/);
    fails(() => history(db, "h2", { notes: "x".repeat(301) }), /CHECK/);
    history(db, "h2", { mode: "backfilled" });
  });
});

describe("opportunity_value", () => {
  const value = (db: SqliteDatabase, id: string, over: Record<string, V>) =>
    insert(db, "opportunity_value", {
      id,
      opportunity_id: "o1",
      amount_minor: 1000000,
      currency: "USD",
      evidence_kind: "buyer_statement",
      evidence_id: "bs1",
      recorded_by: "u1",
      recorded_at: now,
      ...over,
    });
  it("holds a non-negative integer and a three-letter upper-case currency", () => {
    const db = fresh();
    value(db, "v1", {});
    for (const over of [
      { amount_minor: -1 },
      { amount_minor: 1.5 },
      { currency: "usd" },
      { currency: "US" },
      { currency: "US1" },
      { evidence_kind: "guess" },
      { evidence_id: "" },
      { note: "x".repeat(301) },
    ] as Record<string, V>[]) {
      fails(() => value(db, "vx", over), /CHECK/);
    }
  });
});

describe("outcome", () => {
  it("allows a revisit date only for deferred and ties a correction to its reason", () => {
    const db = fresh();
    outcome(db, "c1");
    fails(() => outcome(db, "c2", { revisit_on: "2027-01-10" }), /CHECK/);
    outcome(db, "c2", { result: "deferred", reason_code: "timing", revisit_on: "2027-01-10" });
    fails(() => outcome(db, "c3", { corrects_id: "c1" }), /CHECK/);
    fails(() => outcome(db, "c3", { correction_reason: "typo" }), /CHECK/);
    outcome(db, "c3", { corrects_id: "c1", correction_reason: "Reason was entered wrongly." });
    for (const over of [
      { result: "maybe" },
      { hypotheses_json: "{}" },
      { notes: "x".repeat(301) },
      { reason_code: "" },
    ] as Record<string, V>[]) {
      fails(() => outcome(db, "cx", over), /CHECK/);
    }
  });
});

describe("feedback", () => {
  const feedback = (db: SqliteDatabase, id: string, over: Record<string, V>) =>
    insert(db, "feedback", {
      id,
      opportunity_id: "o1",
      subject_kind: "offer",
      subject_id: "offer-1",
      source: "internal_observation",
      evidence_status: "observed",
      summary: "The buyer asked for a shorter session.",
      evidence_refs_json: "[]",
      recorded_by: "u1",
      recorded_at: now,
      ...over,
    });
  it("makes buyer_confirmed need a buyer statement and a reference, and bounds the summary", () => {
    const db = fresh();
    feedback(db, "f1", {});
    fails(() => feedback(db, "f2", { evidence_status: "buyer_confirmed" }), /CHECK/);
    fails(
      () =>
        feedback(db, "f2", {
          evidence_status: "buyer_confirmed",
          source: "buyer_statement",
          evidence_refs_json: "[]",
        }),
      /CHECK/,
    );
    fails(
      () =>
        feedback(db, "f2", {
          evidence_status: "buyer_confirmed",
          source: "internal_observation",
          evidence_refs_json: JSON.stringify([{ kind: "x", id: "y" }]),
        }),
      /CHECK/,
    );
    feedback(db, "f2", {
      evidence_status: "buyer_confirmed",
      source: "buyer_statement",
      evidence_refs_json: JSON.stringify([{ kind: "buyer_statement", id: "bs1" }]),
    });
    fails(() => feedback(db, "f3", { summary: "" }), /CHECK/);
    fails(() => feedback(db, "f3", { summary: "x".repeat(501) }), /CHECK/);
    fails(() => feedback(db, "f3", { subject_kind: "price" }), /CHECK/);
  });
});

describe("qualification_event", () => {
  it("is unique per source event", () => {
    const db = fresh();
    const ev = (id: string, source: string) =>
      insert(db, "qualification_event", {
        id,
        opportunity_id: "o1",
        qualification_id: "q1",
        item: "funding_path",
        old_status: null,
        new_status: "confirmed",
        source_kind: "qualification",
        source_id: "q1",
        source_event_id: source,
        occurred_at: now,
      });
    ev("qe1", "ev1");
    fails(() => ev("qe2", "ev1"), /UNIQUE/);
  });
});

describe("crm_push", () => {
  it("is unique per change and bounded to known states", () => {
    const db = fresh();
    const push = (id: string, over: Record<string, V> = {}) =>
      insert(db, "crm_push", {
        id,
        opportunity_id: "o1",
        change_id: "h1",
        payload_json: "{}",
        state: "pending",
        attempts: 0,
        next_attempt_at: now,
        created_at: now,
        updated_at: now,
        ...over,
      });
    push("p1");
    fails(() => push("p2"), /UNIQUE/);
    fails(() => push("p3", { change_id: "h2", state: "done" }), /CHECK/);
    fails(() => push("p3", { change_id: "h2", attempts: -1 }), /CHECK/);
    fails(() => push("p3", { change_id: "h2", payload_json: "nope" }), /CHECK/);
  });
});

describe("experiment", () => {
  it("bounds the state and keeps the key unique", () => {
    const db = fresh();
    fails(() => experiment(db, "e2", { key: "k-e1" }), /UNIQUE/);
    fails(() => experiment(db, "e2", { state: "finished" }), /CHECK/);
    fails(() => experiment(db, "e2", { hypothesis: "x".repeat(501) }), /CHECK/);
    fails(() => experiment(db, "e2", { design_json: "nope" }), /CHECK/);
  });
  it("needs a revision with the next version for a change to the design, pass bar or end date once running", () => {
    const db = fresh();
    update(db, "experiment", "e1", { design_json: '{"a":1}' });
    update(db, "experiment", "e1", { state: "running", started_on: "2026-12-04" });
    fails(() => update(db, "experiment", "e1", { pass_bar_json: '{"b":1}' }), /revision/);
    fails(() => update(db, "experiment", "e1", { ends_on: "2026-12-30" }), /revision/);
    insert(db, "experiment_revision", {
      id: "r1",
      experiment_id: "e1",
      version_no: 2,
      before_json: "{}",
      after_json: '{"b":1}',
      reason: "The pass bar was reviewed.",
      revised_by: "u1",
      revised_at: now,
    });
    update(db, "experiment", "e1", { pass_bar_json: '{"b":1}', version_no: 2 });
    fails(
      () => update(db, "experiment", "e1", { design_json: '{"c":1}', version_no: 4 }),
      /revision/,
    );
    update(db, "experiment", "e1", { state: "awaiting_decision" });
  });
});

describe("experiment_revision", () => {
  it("needs a reason of 10 to 300 characters and one version per experiment", () => {
    const db = fresh();
    const rev = (id: string, over: Record<string, V>) =>
      insert(db, "experiment_revision", {
        id,
        experiment_id: "e1",
        version_no: 2,
        before_json: "{}",
        after_json: "{}",
        reason: "A long enough reason.",
        revised_by: "u1",
        revised_at: now,
        ...over,
      });
    fails(() => rev("r1", { reason: "short" }), /CHECK/);
    fails(() => rev("r1", { reason: "x".repeat(301) }), /CHECK/);
    rev("r1", {});
    fails(() => rev("r2", {}), /UNIQUE/);
  });
});

describe("experiment_cohort_member", () => {
  it("is unique per experiment, account and contact", () => {
    const db = fresh();
    const member = (id: string, contact: string | null) =>
      insert(db, "experiment_cohort_member", {
        id,
        experiment_id: "e1",
        account_id: "a1",
        contact_id: contact,
        added_by: "u1",
        added_at: now,
      });
    member("m1", "c1");
    fails(() => member("m2", "c1"), /UNIQUE/);
    member("m3", "c2");
  });
});

describe("experiment_observation", () => {
  it("bounds the kind, channel and text", () => {
    const db = fresh();
    const obs = (id: string, over: Record<string, V>) =>
      insert(db, "experiment_observation", {
        id,
        experiment_id: "e1",
        kind: "note",
        text: "Called the account lead.",
        observed_on: "2026-12-05",
        recorded_by: "u1",
        recorded_at: now,
        ...over,
      });
    obs("o1", {});
    obs("o2", { kind: "contact_attempt", channel: "phone", account_id: "a1" });
    fails(() => obs("o3", { kind: "email" }), /CHECK/);
    fails(() => obs("o3", { channel: "sms" }), /CHECK/);
    fails(() => obs("o3", { text: "" }), /CHECK/);
    fails(() => obs("o3", { text: "x".repeat(501) }), /CHECK/);
  });
});

describe("experiment_decision", () => {
  it("ties extend to a new end date and bounds the decision, rationale and fallback", () => {
    const db = fresh();
    fails(() => decision(db, "d1", { decision: "extend" }), /CHECK/);
    fails(() => decision(db, "d1", { new_ends_on: "2026-12-30" }), /CHECK/);
    decision(db, "d1", { decision: "extend", new_ends_on: "2026-12-30" });
    fails(() => decision(db, "d2", { decision: "maybe" }), /CHECK/);
    fails(() => decision(db, "d2", { rationale: "short" }), /CHECK/);
    fails(() => decision(db, "d2", { rationale: "x".repeat(1001) }), /CHECK/);
    fails(() => decision(db, "d2", { fallback: "give_up" }), /CHECK/);
    decision(db, "d2", { fallback: "prioritise_offer6_icp2" });
    decision(db, "d3", { decision: "inconclusive", fallback: "benchmark_or_program_scoping" });
  });
  it("refuses pass unless every criterion in the kept counts is met", () => {
    const db = fresh();
    const met = JSON.stringify({
      criteria: [
        { key: "sessions_held", state: "met" },
        { key: "funding_path", state: "met" },
      ],
    });
    const mixed = JSON.stringify({
      criteria: [
        { key: "sessions_held", state: "met" },
        { key: "funding_path", state: "incomplete" },
      ],
    });
    fails(() => decision(db, "d1", { decision: "pass", counts_json: mixed }), /pass/);
    fails(() => decision(db, "d1", { decision: "pass", counts_json: "{}" }), /pass/);
    decision(db, "d1", { decision: "pass", counts_json: met });
  });
});

describe("analytics_fact and kpi_target", () => {
  it("keeps one fact per source event, kind and subject", () => {
    const db = fresh();
    fact(db, "f1");
    fails(() => fact(db, "f2", { source_event_id: "ev-f1" }), /UNIQUE/);
    fact(db, "f3", { source_event_id: "ev-f1", subject_id: "r2" });
    fact(db, "f4", { source_event_id: "ev-f1", kind: "workshop_held" });
  });
  it("keeps one target per key and version, with a status label", () => {
    const db = fresh();
    const target = (id: string, over: Record<string, V>) =>
      insert(db, "kpi_target", {
        id,
        kpi_key: "test.kpi",
        version_no: 1,
        value: 70,
        status: "hypothesis",
        source: "guardrails",
        reviewed_at: now,
        recorded_by: "u1",
        recorded_at: now,
        ...over,
      });
    target("t1", {});
    fails(() => target("t2", {}), /UNIQUE/);
    fails(() => target("t2", { version_no: 2, status: "guess" }), /CHECK/);
    fails(() => target("t2", { version_no: 2, source: "x".repeat(101) }), /CHECK/);
    fails(() => target("t2", { version_no: 0 }), /CHECK/);
    target("t2", { version_no: 2, status: "measured" });
  });
});

describe("append-only tables", () => {
  it("refuse UPDATE and DELETE", () => {
    const db = fresh();
    history(db, "h1");
    insert(db, "opportunity_value", {
      id: "v1",
      opportunity_id: "o1",
      amount_minor: 1,
      currency: "USD",
      evidence_kind: "buyer_statement",
      evidence_id: "bs1",
      recorded_by: "u1",
      recorded_at: now,
    });
    outcome(db, "c1");
    insert(db, "feedback", {
      id: "f1",
      opportunity_id: "o1",
      subject_kind: "offer",
      subject_id: "offer-1",
      source: "internal_observation",
      evidence_status: "observed",
      summary: "Note.",
      evidence_refs_json: "[]",
      recorded_by: "u1",
      recorded_at: now,
    });
    insert(db, "qualification_event", {
      id: "qe1",
      opportunity_id: "o1",
      qualification_id: "q1",
      item: "funding_path",
      new_status: "confirmed",
      source_kind: "qualification",
      source_id: "q1",
      source_event_id: "ev1",
      occurred_at: now,
    });
    insert(db, "experiment_revision", {
      id: "r1",
      experiment_id: "e1",
      version_no: 2,
      before_json: "{}",
      after_json: "{}",
      reason: "A long enough reason.",
      revised_by: "u1",
      revised_at: now,
    });
    insert(db, "experiment_observation", {
      id: "ob1",
      experiment_id: "e1",
      kind: "note",
      text: "A note.",
      observed_on: "2026-12-05",
      recorded_by: "u1",
      recorded_at: now,
    });
    decision(db, "d1");
    fact(db, "fa1");
    insert(db, "kpi_target", {
      id: "t1",
      kpi_key: "k",
      version_no: 1,
      value: 1,
      status: "hypothesis",
      source: "s",
      reviewed_at: now,
      recorded_by: "u1",
      recorded_at: now,
    });
    const ids: Record<string, string> = {
      opportunity_stage_history: "h1",
      opportunity_value: "v1",
      outcome: "c1",
      feedback: "f1",
      qualification_event: "qe1",
      experiment_revision: "r1",
      experiment_observation: "ob1",
      experiment_decision: "d1",
      analytics_fact: "fa1",
      kpi_target: "t1",
    };
    for (const t of APPEND_ONLY) {
      const id = ids[t]!;
      fails(
        () => db.raw.prepare(`UPDATE ${t} SET id = id || 'x' WHERE id = ?`).run(id),
        /never changes|cannot be changed/,
      );
      fails(() => db.raw.prepare(`DELETE FROM ${t} WHERE id = ?`).run(id), /cannot be deleted/);
    }
  });
});

describe("views", () => {
  it("give one row per account and step, with the step's first time", () => {
    const db = fresh();
    fact(db, "f1", { kind: "offer_requested", occurred_at: "2026-12-05T00:00:00.000Z" });
    fact(db, "f2", {
      kind: "offer_requested",
      occurred_at: "2026-12-04T00:00:00.000Z",
      subject_id: "r2",
    });
    fact(db, "f3", { kind: "workshop_booked", subject_id: "w1" });
    fact(db, "f4", { kind: "workshop_held", subject_id: "w1", offer_key: "offer-6" });
    const rows = db.raw
      .prepare("SELECT account_id, step, first_at FROM v_funnel_offer1 ORDER BY step")
      .all();
    expect(rows).toEqual([
      { account_id: "a1", step: "booked", first_at: now },
      { account_id: "a1", step: "requested", first_at: "2026-12-04T00:00:00.000Z" },
    ]);
    expect(db.raw.prepare("SELECT step FROM v_funnel_offer6").all()).toEqual([{ step: "held" }]);
  });
  it("keeps a download in the Offer 5 funnel and counts a later request there, never as qualified", () => {
    const db = fresh();
    fact(db, "f1", {
      kind: "lead_magnet_downloaded",
      offer_key: "offer-5",
      occurred_at: "2026-12-01T00:00:00.000Z",
    });
    fact(db, "f2", { kind: "offer_requested", offer_key: "offer-1", occurred_at: now });
    fact(db, "f3", {
      kind: "offer_requested",
      account_id: "a2",
      offer_key: "offer-1",
      occurred_at: now,
    });
    const steps = db.raw
      .prepare("SELECT account_id, step FROM v_funnel_offer5 ORDER BY account_id, step")
      .all();
    expect(steps).toEqual([
      { account_id: "a1", step: "downloaded" },
      { account_id: "a1", step: "requested" },
    ]);
    expect(
      db.raw.prepare("SELECT account_id, step FROM v_funnel_offer1 ORDER BY account_id").all(),
    ).toEqual([
      { account_id: "a1", step: "requested" },
      { account_id: "a2", step: "requested" },
    ]);
  });
  it("lists the stage reached by each opportunity", () => {
    const db = fresh();
    fact(db, "f1", {
      kind: "stage_changed",
      subject_id: "o1",
      details_json: JSON.stringify({ to_stage: "researched", from_stage: "target_identified" }),
    });
    expect(
      db.raw.prepare("SELECT opportunity_id, account_id, step FROM v_pipeline_stage").all(),
    ).toEqual([{ opportunity_id: "o1", account_id: "a1", step: "researched" }]);
  });
});
