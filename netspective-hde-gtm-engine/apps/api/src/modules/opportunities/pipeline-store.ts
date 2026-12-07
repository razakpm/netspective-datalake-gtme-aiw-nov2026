import type { Tx } from "@gtm/db";
import type { HistoryMode, Stage } from "@gtm/domain";

// Persistence for the pipeline (feature 012). Plain SQL over the opportunity tables of migration 0034. Nothing here
// decides anything: the rules are pure code in `packages/domain/src/pipeline`.

export interface OpportunityRow {
  id: string;
  accountId: string;
  stage: Stage;
  state: "open" | "closed";
  offerKey: string | null;
  paidTypeKey: string | null;
  ownerUserId: string | null;
  previousId: string | null;
  flags: string[];
  openedBy: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
}
type Raw = Record<string, unknown>;
const opp = (r: Raw): OpportunityRow => ({
  id: r["id"] as string,
  accountId: r["account_id"] as string,
  stage: r["stage"] as Stage,
  state: r["state"] as "open" | "closed",
  offerKey: (r["offer_key"] as string | null) ?? null,
  paidTypeKey: (r["paid_type_key"] as string | null) ?? null,
  ownerUserId: (r["owner_user_id"] as string | null) ?? null,
  previousId: (r["previous_id"] as string | null) ?? null,
  flags: JSON.parse(r["flags_json"] as string) as string[],
  openedBy: r["opened_by"] as string,
  createdAt: r["created_at"] as string,
  updatedAt: r["updated_at"] as string,
  closedAt: (r["closed_at"] as string | null) ?? null,
});

export const getOpportunity = (tx: Tx, id: string): OpportunityRow | undefined => {
  const r = tx.prepare("SELECT * FROM opportunity WHERE id = ?").get(id) as Raw | undefined;
  return r ? opp(r) : undefined;
};
export const openOpportunityOf = (tx: Tx, accountId: string): OpportunityRow | undefined => {
  const r = tx
    .prepare("SELECT * FROM opportunity WHERE account_id = ? AND state = 'open'")
    .get(accountId) as Raw | undefined;
  return r ? opp(r) : undefined;
};
export const opportunitiesOfAccount = (tx: Tx, accountId: string): OpportunityRow[] =>
  (
    tx
      .prepare("SELECT * FROM opportunity WHERE account_id = ? ORDER BY created_at, rowid")
      .all(accountId) as Raw[]
  ).map(opp);

export function insertOpportunity(tx: Tx, o: OpportunityRow): void {
  tx.prepare(
    `INSERT INTO opportunity (id, account_id, stage, state, offer_key, paid_type_key, owner_user_id, previous_id,
       flags_json, opened_by, created_at, updated_at, closed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    o.id,
    o.accountId,
    o.stage,
    o.state,
    o.offerKey,
    o.paidTypeKey,
    o.ownerUserId,
    o.previousId,
    JSON.stringify(o.flags),
    o.openedBy,
    o.createdAt,
    o.updatedAt,
    o.closedAt,
  );
}

export interface OpportunityChange {
  stage?: Stage;
  state?: "open" | "closed";
  offerKey?: string | null;
  paidTypeKey?: string | null;
  ownerUserId?: string | null;
  flags?: string[];
  closedAt?: string | null;
}
export function updateOpportunity(tx: Tx, id: string, c: OpportunityChange, at: string): void {
  const sets: string[] = ["updated_at = ?"];
  const args: (string | null)[] = [at];
  const put = (col: string, v: string | null | undefined) => {
    if (v !== undefined) {
      sets.push(`${col} = ?`);
      args.push(v);
    }
  };
  put("stage", c.stage);
  put("state", c.state);
  put("offer_key", c.offerKey);
  put("paid_type_key", c.paidTypeKey);
  put("owner_user_id", c.ownerUserId);
  put("closed_at", c.closedAt);
  if (c.flags !== undefined) put("flags_json", JSON.stringify(c.flags));
  tx.prepare(`UPDATE opportunity SET ${sets.join(", ")} WHERE id = ?`).run(...args, id);
}

export interface HistoryRow {
  id: string;
  opportunityId: string;
  fromStage: Stage | null;
  toStage: Stage;
  mode: HistoryMode;
  actorType: "human" | "system";
  actorId: string | null;
  reasonCode: string | null;
  notes: string | null;
  sourceEventId: string | null;
  occurredAt: string;
  recordedAt: string;
}
export function insertHistory(tx: Tx, h: HistoryRow): boolean {
  const r = tx
    .prepare(
      `INSERT OR IGNORE INTO opportunity_stage_history (id, opportunity_id, from_stage, to_stage, mode, actor_type,
         actor_id, reason_code, notes, source_event_id, occurred_at, recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      h.id,
      h.opportunityId,
      h.fromStage,
      h.toStage,
      h.mode,
      h.actorType,
      h.actorId,
      h.reasonCode,
      h.notes,
      h.sourceEventId,
      h.occurredAt,
      h.recordedAt,
    );
  return Number(r.changes) > 0;
}
export const listHistory = (tx: Tx, opportunityId: string): HistoryRow[] =>
  (
    tx
      .prepare(
        "SELECT * FROM opportunity_stage_history WHERE opportunity_id = ? ORDER BY occurred_at, recorded_at, rowid",
      )
      .all(opportunityId) as Raw[]
  ).map((r) => ({
    id: r["id"] as string,
    opportunityId: r["opportunity_id"] as string,
    fromStage: (r["from_stage"] as Stage | null) ?? null,
    toStage: r["to_stage"] as Stage,
    mode: r["mode"] as HistoryMode,
    actorType: r["actor_type"] as "human" | "system",
    actorId: (r["actor_id"] as string | null) ?? null,
    reasonCode: (r["reason_code"] as string | null) ?? null,
    notes: (r["notes"] as string | null) ?? null,
    sourceEventId: (r["source_event_id"] as string | null) ?? null,
    occurredAt: r["occurred_at"] as string,
    recordedAt: r["recorded_at"] as string,
  }));

export interface OutcomeRow {
  id: string;
  opportunityId: string;
  result: "won" | "lost" | "deferred" | "disqualified";
  reasonCode: string;
  notes: string | null;
  offerKey: string | null;
  paidTypeKey: string | null;
  hypotheses: { hypothesisId: string; verdict: "validated" | "rejected" }[];
  revisitOn: string | null;
  correctsId: string | null;
  correctionReason: string | null;
  recordedBy: string;
  recordedAt: string;
}
export function insertOutcome(tx: Tx, o: OutcomeRow): void {
  tx.prepare(
    `INSERT INTO outcome (id, opportunity_id, result, reason_code, notes, offer_key, paid_type_key, hypotheses_json,
       revisit_on, corrects_id, correction_reason, recorded_by, recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    o.id,
    o.opportunityId,
    o.result,
    o.reasonCode,
    o.notes,
    o.offerKey,
    o.paidTypeKey,
    JSON.stringify(o.hypotheses),
    o.revisitOn,
    o.correctsId,
    o.correctionReason,
    o.recordedBy,
    o.recordedAt,
  );
}
const outcome = (r: Raw): OutcomeRow => ({
  id: r["id"] as string,
  opportunityId: r["opportunity_id"] as string,
  result: r["result"] as OutcomeRow["result"],
  reasonCode: r["reason_code"] as string,
  notes: (r["notes"] as string | null) ?? null,
  offerKey: (r["offer_key"] as string | null) ?? null,
  paidTypeKey: (r["paid_type_key"] as string | null) ?? null,
  hypotheses: JSON.parse(r["hypotheses_json"] as string) as OutcomeRow["hypotheses"],
  revisitOn: (r["revisit_on"] as string | null) ?? null,
  correctsId: (r["corrects_id"] as string | null) ?? null,
  correctionReason: (r["correction_reason"] as string | null) ?? null,
  recordedBy: r["recorded_by"] as string,
  recordedAt: r["recorded_at"] as string,
});
export const listOutcomes = (tx: Tx, opportunityId: string): OutcomeRow[] =>
  (
    tx
      .prepare("SELECT * FROM outcome WHERE opportunity_id = ? ORDER BY recorded_at, rowid")
      .all(opportunityId) as Raw[]
  ).map(outcome);
export const getOutcome = (tx: Tx, id: string): OutcomeRow | undefined => {
  const r = tx.prepare("SELECT * FROM outcome WHERE id = ?").get(id) as Raw | undefined;
  return r ? outcome(r) : undefined;
};

export interface ValueRow {
  id: string;
  opportunityId: string;
  amountMinor: number;
  currency: string;
  evidenceKind: string;
  evidenceId: string;
  note: string | null;
  recordedBy: string;
  recordedAt: string;
}
export function insertValue(tx: Tx, v: ValueRow): void {
  tx.prepare(
    `INSERT INTO opportunity_value (id, opportunity_id, amount_minor, currency, evidence_kind, evidence_id, note,
       recorded_by, recorded_at) VALUES (?,?,?,?,?,?,?,?,?)`,
  ).run(
    v.id,
    v.opportunityId,
    v.amountMinor,
    v.currency,
    v.evidenceKind,
    v.evidenceId,
    v.note,
    v.recordedBy,
    v.recordedAt,
  );
}
export const latestValue = (tx: Tx, opportunityId: string): ValueRow | undefined => {
  const r = tx
    .prepare(
      "SELECT * FROM opportunity_value WHERE opportunity_id = ? ORDER BY recorded_at DESC, rowid DESC LIMIT 1",
    )
    .get(opportunityId) as Raw | undefined;
  return r
    ? {
        id: r["id"] as string,
        opportunityId,
        amountMinor: r["amount_minor"] as number,
        currency: r["currency"] as string,
        evidenceKind: r["evidence_kind"] as string,
        evidenceId: r["evidence_id"] as string,
        note: (r["note"] as string | null) ?? null,
        recordedBy: r["recorded_by"] as string,
        recordedAt: r["recorded_at"] as string,
      }
    : undefined;
};

export interface FeedbackRow {
  id: string;
  opportunityId: string | null;
  subjectKind: string;
  subjectId: string;
  source: string;
  evidenceStatus: "buyer_confirmed" | "observed";
  summary: string;
  evidenceRefs: { kind: string; id: string }[];
  recordedBy: string;
  recordedAt: string;
}
export const listFeedback = (tx: Tx, opportunityId: string): FeedbackRow[] =>
  (
    tx
      .prepare("SELECT * FROM feedback WHERE opportunity_id = ? ORDER BY recorded_at, rowid")
      .all(opportunityId) as Raw[]
  ).map((r) => ({
    id: r["id"] as string,
    opportunityId: r["opportunity_id"] as string,
    subjectKind: r["subject_kind"] as string,
    subjectId: r["subject_id"] as string,
    source: r["source"] as string,
    evidenceStatus: r["evidence_status"] as FeedbackRow["evidenceStatus"],
    summary: r["summary"] as string,
    evidenceRefs: JSON.parse(r["evidence_refs_json"] as string) as FeedbackRow["evidenceRefs"],
    recordedBy: r["recorded_by"] as string,
    recordedAt: r["recorded_at"] as string,
  }));

export interface QualificationEventRow {
  id: string;
  item: string;
  oldStatus: string | null;
  newStatus: string;
  sourceKind: string;
  sourceId: string;
  occurredAt: string;
}
export const listQualificationEvents = (tx: Tx, opportunityId: string): QualificationEventRow[] =>
  (
    tx
      .prepare(
        "SELECT id, item, old_status, new_status, source_kind, source_id, occurred_at FROM qualification_event WHERE opportunity_id = ? ORDER BY occurred_at, rowid",
      )
      .all(opportunityId) as Raw[]
  ).map((r) => ({
    id: r["id"] as string,
    item: r["item"] as string,
    oldStatus: (r["old_status"] as string | null) ?? null,
    newStatus: r["new_status"] as string,
    sourceKind: r["source_kind"] as string,
    sourceId: r["source_id"] as string,
    occurredAt: r["occurred_at"] as string,
  }));
