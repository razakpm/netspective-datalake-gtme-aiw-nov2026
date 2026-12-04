import { describe, expect, it } from "vitest";
import { migrate, seedReference, SqliteDatabase } from "../src/index.js";
import { COLUMN_CLASSIFICATION } from "../src/classification.js";

// Migration 0033 (feature 011 task T005, data-model.md): constraints, triggers and the schema scan.
const now = "2026-12-04T09:00:00.000Z";
type V = string | number | null;
const TABLES = [
  "intent_assessment",
  "next_best_action",
  "nba_decision",
  "intent_cursor",
  "intent_pending",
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
const why = JSON.stringify({ this: "a", now: "b", person: "c", wouldChange: "d" });

const assessment = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "intent_assessment", {
    id,
    account_id: "a1",
    version_no: 1,
    dimensions_json: "{}",
    confidence: "low",
    buying_stage: "no_signal",
    score: 10,
    rationale: "Fit unknown.",
    rules_version: "intent-rules-1",
    inputs_hash: "h1",
    trigger: "request",
    created_at: now,
    ...over,
  });
const action = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "next_best_action", {
    id,
    account_id: "a1",
    assessment_id: "as1",
    action: "research_account",
    target_kind: "account",
    target_id: "a1",
    reason: "Research the account.",
    why_json: why,
    evidence_refs_json: JSON.stringify([{ kind: "account", id: "a1" }]),
    contradicting_refs_json: "[]",
    urgency: "low",
    confidence: "low",
    owner_role: "gtm_operator",
    approval: "none",
    review_at: now,
    alternatives_json: "[]",
    allowed_json: "{}",
    assisted: 0,
    state: "open",
    rules_version: "intent-rules-1",
    created_at: now,
    updated_at: now,
    ...over,
  });

function fresh() {
  const db = new SqliteDatabase();
  migrate(db);
  db.transaction((tx) => seedReference(tx));
  for (const id of ["a1", "a2"]) {
    insert(db, "account", { id, name: id, name_normalised: id, created_at: now, updated_at: now });
  }
  assessment(db, "as1");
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
  it("has no column that could hold a price, an amount, a budget, a password, a secret or a token", () => {
    const db = fresh();
    const banned = new Set([
      "price",
      "amount",
      "budget",
      "password",
      "secret",
      "token",
      "credential",
    ]);
    for (const t of TABLES) {
      for (const { name } of db.raw.prepare(`PRAGMA table_info("${t}")`).all() as {
        name: string;
      }[]) {
        for (const token of name.split("_")) expect(banned.has(token), `${t}.${name}`).toBe(false);
      }
    }
  });
  it("seeds the watcher's one cursor row", () => {
    expect(fresh().raw.prepare("SELECT name, last_event_id FROM intent_cursor").all()).toEqual([
      { name: "outbox", last_event_id: "" },
    ]);
  });
});

describe("intent_assessment", () => {
  it("keeps every version, unique per account, and never changes or deletes one", () => {
    const db = fresh();
    fails(() => assessment(db, "as1b"), /UNIQUE/);
    assessment(db, "as2", { version_no: 2 });
    fails(() => update(db, "intent_assessment", "as1", { rationale: "changed" }), /never changes/);
    fails(
      () => db.raw.prepare("DELETE FROM intent_assessment WHERE id = 'as1'").run(),
      /cannot be deleted/,
    );
  });
  it.each([
    [{ version_no: 0 }],
    [{ score: 101 }],
    [{ score: -1 }],
    [{ rationale: "x".repeat(601) }],
    [{ rationale: "" }],
    [{ confidence: "certain" }],
    [{ buying_stage: "closed_won" }],
    [{ trigger: "manual" }],
    [{ dimensions_json: "not json" }],
  ] as [Record<string, V>][])("refuses %j", (over) => {
    fails(() => assessment(fresh(), "x", { version_no: 9, ...over }), /CHECK|constraint/);
  });
});

describe("next_best_action", () => {
  it("allows one open or snoozed action per account, any number of decided ones", () => {
    const db = fresh();
    action(db, "n1");
    fails(() => action(db, "n2"), /UNIQUE/);
    fails(() => action(db, "n2", { state: "snoozed", snoozed_until: now }), /UNIQUE/);
    update(db, "next_best_action", "n1", { state: "accepted" });
    action(db, "n2");
    update(db, "next_best_action", "n2", { state: "accepted" });
    action(db, "n3");
    action(db, "n4", { account_id: "a2" });
  });
  it.each([
    [{ evidence_refs_json: "[]" }],
    [{ contradicting_refs_json: "{}" }],
    [{ assisted: 1 }],
    [{ assisted: 1, ai_invocation_id: null, model: "m" }],
    [{ alternatives_json: JSON.stringify([1, 2, 3]) }],
    [{ why_json: JSON.stringify({ this: "a", now: "b", person: "c" }) }],
    [
      {
        why_json: JSON.stringify({
          this: "x".repeat(301),
          now: "b",
          person: "c",
          wouldChange: "d",
        }),
      },
    ],
    [{ reason: "x".repeat(601) }],
    [{ action: "send_email" }],
    [{ target_kind: "user" }],
    [{ urgency: "urgent" }],
    [{ approval: "admin" }],
    [{ state: "done" }],
    [{ state: "snoozed" }],
    [{ state: "superseded" }],
    [{ superseded_reason: "expired", state: "superseded" }],
  ] as [Record<string, V>][])("refuses %j", (over) => {
    fails(() => action(fresh(), "x", over), /CHECK|constraint|FOREIGN/);
  });
  it("lets only the state columns change, and never deletes", () => {
    const db = fresh();
    action(db, "n1");
    for (const change of [
      { action: "do_nothing" } as Record<string, V>,
      { reason: "other" },
      { evidence_refs_json: "[{}]" },
      { assisted: 1 },
    ]) {
      fails(() => update(db, "next_best_action", "n1", change), /never changes/);
    }
    update(db, "next_best_action", "n1", { state: "snoozed", snoozed_until: now, updated_at: now });
    update(db, "next_best_action", "n1", { state: "open", snoozed_until: null });
    fails(
      () => db.raw.prepare("DELETE FROM next_best_action WHERE id = 'n1'").run(),
      /cannot be deleted/,
    );
  });
  it("keeps decided, superseded and expired actions final; an accepted one may only be flagged", () => {
    const db = fresh();
    action(db, "n1");
    update(db, "next_best_action", "n1", { state: "accepted" });
    update(db, "next_best_action", "n1", { no_longer_allowed_rule: "target_not_contactable" });
    update(db, "next_best_action", "n1", { inputs_changed_at: now });
    fails(() => update(db, "next_best_action", "n1", { state: "open" }), /final/);
    action(db, "n2");
    update(db, "next_best_action", "n2", { state: "superseded", superseded_reason: "capacity" });
    fails(() => update(db, "next_best_action", "n2", { no_longer_allowed_rule: "x" }), /final/);
    fails(() => update(db, "next_best_action", "n2", { superseded_reason: "icp" }), /final/);
    action(db, "n3");
    update(db, "next_best_action", "n3", { state: "expired" });
    fails(() => update(db, "next_best_action", "n3", { state: "open" }), /final/);
  });
});

describe("nba_decision", () => {
  const decide = (db: SqliteDatabase, id: string, over: Record<string, V>) =>
    insert(db, "nba_decision", { id, action_id: "n1", decided_by: "u1", decided_at: now, ...over });
  it("needs a reason to reject, a date to snooze and an owner to accept", () => {
    const db = fresh();
    action(db, "n1");
    fails(() => decide(db, "d1", { decision: "reject" }), /CHECK/);
    fails(() => decide(db, "d1", { decision: "reject", reason_code: "because" }), /CHECK/);
    fails(() => decide(db, "d1", { decision: "snooze" }), /CHECK/);
    fails(() => decide(db, "d1", { decision: "accept" }), /CHECK/);
    fails(() => decide(db, "d1", { decision: "approve", owner_role: "x" }), /CHECK/);
    fails(
      () => decide(db, "d1", { decision: "reject", reason_code: "other", notes: "x".repeat(301) }),
      /CHECK/,
    );
    decide(db, "d1", { decision: "reject", reason_code: "wrong_timing" });
    decide(db, "d2", { decision: "snooze", snoozed_until: now });
    decide(db, "d3", { decision: "accept", owner_role: "gtm_operator", due_on: "2026-12-10" });
    fails(
      () => db.raw.prepare("UPDATE nba_decision SET notes = 'x' WHERE id = 'd1'").run(),
      /never changes/,
    );
    fails(
      () => db.raw.prepare("DELETE FROM nba_decision WHERE id = 'd1'").run(),
      /cannot be deleted/,
    );
  });
});
