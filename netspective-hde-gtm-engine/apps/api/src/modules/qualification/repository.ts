import type { Tx } from "@gtm/db";
import type { FactRow as Dimension, FactStatus, Source } from "@gtm/domain";

// Persistence for qualifications, facts, evidence and problem statements (feature 008, migration 0025).
// SQL only: every rule lives in packages/domain or the services.

// node:sqlite rows have no prototype; copy them into plain objects.
const plain = <T>(row: unknown): T => ({ ...(row as object) }) as T;
const many = <T>(rows: unknown[]): T[] => rows.map((r) => plain<T>(r));

// ---- qualification ----------------------------------------------------------------------------
export interface QualificationRow {
  id: string;
  workshopId: string;
  accountId: string;
  contactId: string;
  offerId: string;
  createdBy: string;
  createdAt: string;
}
const QUALIFICATION =
  'id, workshop_id AS "workshopId", account_id AS "accountId", contact_id AS "contactId", offer_id AS "offerId", created_by AS "createdBy", created_at AS "createdAt"';

export function insertQualification(tx: Tx, q: QualificationRow): void {
  tx.prepare(
    "INSERT INTO qualification (id, workshop_id, account_id, contact_id, offer_id, created_by, created_at) VALUES (?,?,?,?,?,?,?)",
  ).run(q.id, q.workshopId, q.accountId, q.contactId, q.offerId, q.createdBy, q.createdAt);
}
export function getQualification(tx: Tx, id: string): QualificationRow | undefined {
  const row = tx.prepare(`SELECT ${QUALIFICATION} FROM qualification WHERE id = ?`).get(id);
  return row ? plain<QualificationRow>(row) : undefined;
}
export function qualificationForWorkshop(tx: Tx, workshopId: string): QualificationRow | undefined {
  const row = tx
    .prepare(`SELECT ${QUALIFICATION} FROM qualification WHERE workshop_id = ?`)
    .get(workshopId);
  return row ? plain<QualificationRow>(row) : undefined;
}
export function listQualifications(
  tx: Tx,
  filter: { offerId?: string | undefined } = {},
): QualificationRow[] {
  return many<QualificationRow>(
    tx
      .prepare(
        `SELECT ${QUALIFICATION} FROM qualification WHERE (? IS NULL OR offer_id = ?) ORDER BY created_at DESC, rowid DESC LIMIT 200`,
      )
      .all(filter.offerId ?? null, filter.offerId ?? null),
  );
}
/** Earlier qualifications of the same account and offer, for read-only reference. */
export function earlierQualificationIds(tx: Tx, q: QualificationRow): string[] {
  return (
    tx
      .prepare(
        "SELECT id FROM qualification WHERE account_id = ? AND offer_id = ? AND id <> ? AND rowid < (SELECT rowid FROM qualification WHERE id = ?) ORDER BY rowid DESC",
      )
      .all(q.accountId, q.offerId, q.id, q.id) as { id: string }[]
  ).map((r) => r.id);
}

// ---- problem statements -----------------------------------------------------------------------
export interface ProblemStatementRow {
  id: string;
  qualificationId: string;
  revisionNo: number;
  statement: string;
  hypothesisId: string | null;
  findingId: string | null;
  recordedBy: string;
  recordedAt: string;
}
const PROBLEM =
  'id, qualification_id AS "qualificationId", revision_no AS "revisionNo", statement, hypothesis_id AS "hypothesisId", finding_id AS "findingId", recorded_by AS "recordedBy", recorded_at AS "recordedAt"';

export function listProblemStatements(tx: Tx, qualificationId: string): ProblemStatementRow[] {
  return many<ProblemStatementRow>(
    tx
      .prepare(
        `SELECT ${PROBLEM} FROM problem_statement WHERE qualification_id = ? ORDER BY revision_no`,
      )
      .all(qualificationId),
  );
}
export function getProblemStatement(tx: Tx, id: string): ProblemStatementRow | undefined {
  const row = tx.prepare(`SELECT ${PROBLEM} FROM problem_statement WHERE id = ?`).get(id);
  return row ? plain<ProblemStatementRow>(row) : undefined;
}
export function insertProblemStatement(tx: Tx, p: ProblemStatementRow): void {
  tx.prepare(
    "INSERT INTO problem_statement (id, qualification_id, revision_no, statement, hypothesis_id, finding_id, recorded_by, recorded_at) VALUES (?,?,?,?,?,?,?,?)",
  ).run(
    p.id,
    p.qualificationId,
    p.revisionNo,
    p.statement,
    p.hypothesisId,
    p.findingId,
    p.recordedBy,
    p.recordedAt,
  );
}
export function hypothesisBelongsToAccount(
  tx: Tx,
  hypothesisId: string,
  accountId: string,
): boolean {
  return (
    tx
      .prepare("SELECT 1 FROM account_hypothesis WHERE id = ? AND account_id = ?")
      .get(hypothesisId, accountId) !== undefined
  );
}
export function findingBelongsToWorkshop(tx: Tx, findingId: string, workshopId: string): boolean {
  return (
    tx
      .prepare("SELECT 1 FROM workshop_finding WHERE id = ? AND workshop_id = ?")
      .get(findingId, workshopId) !== undefined
  );
}

// ---- evidence ---------------------------------------------------------------------------------
export interface EvidenceRow {
  id: string;
  qualificationId: string;
  kind: "record" | "note";
  evidenceRefId: string | null;
  note: string | null;
  source: Source | null;
  statedByLabel: string | null;
  buyerSide: number | null;
  occurredOn: string | null;
  recordedBy: string;
  recordedAt: string;
}
const EVIDENCE =
  'id, qualification_id AS "qualificationId", kind, evidence_ref_id AS "evidenceRefId", note, source, stated_by_label AS "statedByLabel", buyer_side AS "buyerSide", occurred_on AS "occurredOn", recorded_by AS "recordedBy", recorded_at AS "recordedAt"';

export function insertEvidence(tx: Tx, e: EvidenceRow): void {
  tx.prepare(
    "INSERT INTO qualification_evidence (id, qualification_id, kind, evidence_ref_id, note, source, stated_by_label, buyer_side, occurred_on, recorded_by, recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  ).run(
    e.id,
    e.qualificationId,
    e.kind,
    e.evidenceRefId,
    e.note,
    e.source,
    e.statedByLabel,
    e.buyerSide,
    e.occurredOn,
    e.recordedBy,
    e.recordedAt,
  );
}
export function getEvidence(tx: Tx, id: string): EvidenceRow | undefined {
  const row = tx.prepare(`SELECT ${EVIDENCE} FROM qualification_evidence WHERE id = ?`).get(id);
  return row ? plain<EvidenceRow>(row) : undefined;
}
export function evidenceRecordOfAccount(
  tx: Tx,
  evidenceRefId: string,
  accountId: string,
): { id: string; status: string } | undefined {
  const row = tx
    .prepare("SELECT id, status FROM evidence_reference WHERE id = ? AND account_id = ?")
    .get(evidenceRefId, accountId);
  return row ? plain<{ id: string; status: string }>(row) : undefined;
}

export interface EvidenceFlagRow {
  id: string;
  evidenceId: string;
  reason: string;
  flaggedBy: string;
  flaggedAt: string;
}
export function insertEvidenceFlag(tx: Tx, f: EvidenceFlagRow): void {
  tx.prepare(
    "INSERT INTO qualification_evidence_flag (id, evidence_id, reason, flagged_by, flagged_at) VALUES (?,?,?,?,?)",
  ).run(f.id, f.evidenceId, f.reason, f.flaggedBy, f.flaggedAt);
}

/**
 * What each piece of evidence says about itself when read (research R-03): a buyer statement, flagged,
 * its record gone, or a newer contradictory record of the same account and topic.
 */
export interface EvidenceFacts {
  id: string;
  kind: "record" | "note";
  evidenceRefId: string | null;
  note: string | null;
  source: Source | null;
  statedByLabel: string | null;
  occurredOn: string | null;
  recordedAt: string;
  buyerStatement: boolean;
  flagged: boolean;
  removed: boolean;
  contradicted: boolean;
}
export function evidenceFacts(tx: Tx, ids: readonly string[]): EvidenceFacts[] {
  if (ids.length === 0) return [];
  const marks = ids.map(() => "?").join(",");
  const rows = tx
    .prepare(
      `SELECT e.id, e.kind, e.evidence_ref_id AS evidenceRefId, e.note, e.source, e.stated_by_label AS statedByLabel,
              e.occurred_on AS occurredOn, e.recorded_at AS recordedAt, e.buyer_side AS buyerSide,
              r.id AS recordId, r.status AS recordStatus,
              EXISTS (SELECT 1 FROM qualification_evidence_flag f WHERE f.evidence_id = e.id) AS flagged,
              EXISTS (SELECT 1 FROM evidence_reference n WHERE r.id IS NOT NULL
                AND n.account_id = r.account_id AND n.topic = r.topic AND n.status = 'contradictory'
                AND n.rowid > r.rowid) AS newerContradiction
         FROM qualification_evidence e
         LEFT JOIN evidence_reference r ON r.id = e.evidence_ref_id
        WHERE e.id IN (${marks})
        ORDER BY e.rowid`,
    )
    .all(...ids) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({
    id: r["id"] as string,
    kind: r["kind"] as "record" | "note",
    evidenceRefId: r["evidenceRefId"] as string | null,
    note: r["note"] as string | null,
    source: r["source"] as Source | null,
    statedByLabel: r["statedByLabel"] as string | null,
    occurredOn: r["occurredOn"] as string | null,
    recordedAt: r["recordedAt"] as string,
    buyerStatement:
      r["kind"] === "record" ? r["recordStatus"] === "buyer_confirmed" : r["buyerSide"] === 1,
    flagged: r["flagged"] === 1,
    removed: r["kind"] === "record" && r["recordId"] === null,
    contradicted:
      r["kind"] === "record" &&
      (r["recordStatus"] === "contradictory" || r["newerContradiction"] === 1),
  }));
}
export function evidenceIdsOfQualification(tx: Tx, qualificationId: string): string[] {
  return (
    tx
      .prepare("SELECT id FROM qualification_evidence WHERE qualification_id = ? ORDER BY rowid")
      .all(qualificationId) as { id: string }[]
  ).map((r) => r.id);
}

// ---- facts and their versions -----------------------------------------------------------------
export interface FactHeadRow {
  id: string;
  qualificationId: string;
  dimension: Dimension;
  status: FactStatus;
  currentVersionNo: number;
  lockNo: number;
  updatedAt: string;
}
const FACT =
  'id, qualification_id AS "qualificationId", dimension, status, current_version_no AS "currentVersionNo", lock_no AS "lockNo", updated_at AS "updatedAt"';

export interface FactVersionRow {
  id: string;
  factId: string;
  versionNo: number;
  status: FactStatus;
  valueJson: string | null;
  source: Source | null;
  occurredOn: string | null;
  basis: string | null;
  changeReason: string | null;
  viaAssessmentId: string | null;
  recordedBy: string;
  recordedAt: string;
}
const VERSION =
  'id, fact_id AS "factId", version_no AS "versionNo", status, value_json AS "valueJson", source, occurred_on AS "occurredOn", basis, change_reason AS "changeReason", via_assessment_id AS "viaAssessmentId", recorded_by AS "recordedBy", recorded_at AS "recordedAt"';

export function insertFactHead(tx: Tx, f: FactHeadRow): void {
  tx.prepare(
    "INSERT INTO qualification_fact (id, qualification_id, dimension, status, current_version_no, lock_no, updated_at) VALUES (?,?,?,?,?,?,?)",
  ).run(f.id, f.qualificationId, f.dimension, f.status, f.currentVersionNo, f.lockNo, f.updatedAt);
}
export function insertFactVersion(tx: Tx, v: FactVersionRow, evidenceIds: readonly string[]): void {
  tx.prepare(
    "INSERT INTO qualification_fact_version (id, fact_id, version_no, status, value_json, source, occurred_on, basis, change_reason, via_assessment_id, recorded_by, recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
  ).run(
    v.id,
    v.factId,
    v.versionNo,
    v.status,
    v.valueJson,
    v.source,
    v.occurredOn,
    v.basis,
    v.changeReason,
    v.viaAssessmentId,
    v.recordedBy,
    v.recordedAt,
  );
  for (const evidenceId of evidenceIds) {
    tx.prepare(
      "INSERT INTO qualification_fact_evidence (fact_version_id, evidence_id) VALUES (?,?)",
    ).run(v.id, evidenceId);
  }
}
/** Move the head if nobody else moved it first. False means the caller's copy is stale. */
export function moveFactHead(
  tx: Tx,
  id: string,
  expectedLockNo: number,
  next: { status: FactStatus; versionNo: number; at: string },
): boolean {
  const result = tx
    .prepare(
      "UPDATE qualification_fact SET status = ?, current_version_no = ?, lock_no = lock_no + 1, updated_at = ? WHERE id = ? AND lock_no = ?",
    )
    .run(next.status, next.versionNo, next.at, id, expectedLockNo);
  return Number(result.changes) === 1;
}
export function getFactHead(tx: Tx, id: string): FactHeadRow | undefined {
  const row = tx.prepare(`SELECT ${FACT} FROM qualification_fact WHERE id = ?`).get(id);
  return row ? plain<FactHeadRow>(row) : undefined;
}
export function listFactHeads(tx: Tx, qualificationId: string): FactHeadRow[] {
  return many<FactHeadRow>(
    tx
      .prepare(`SELECT ${FACT} FROM qualification_fact WHERE qualification_id = ? ORDER BY rowid`)
      .all(qualificationId),
  );
}
export function listFactVersions(tx: Tx, factId: string): FactVersionRow[] {
  return many<FactVersionRow>(
    tx
      .prepare(
        `SELECT ${VERSION} FROM qualification_fact_version WHERE fact_id = ? ORDER BY version_no`,
      )
      .all(factId),
  );
}
export function evidenceIdsOfVersion(tx: Tx, versionId: string): string[] {
  return (
    tx
      .prepare(
        "SELECT evidence_id FROM qualification_fact_evidence WHERE fact_version_id = ? ORDER BY rowid",
      )
      .all(versionId) as { evidence_id: string }[]
  ).map((r) => r.evidence_id);
}

export function accountName(tx: Tx, accountId: string): string | null {
  const row = tx.prepare("SELECT name FROM account WHERE id = ?").get(accountId) as
    { name: string } | undefined;
  return row?.name ?? null;
}

// ---- rule set versions ------------------------------------------------------------------------
export interface RuleRow {
  id: string;
  versionNo: number;
  contentJson: string;
  rationale: string;
  status: "proposed" | "approved";
  proposedBy: string;
  proposedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
}
const RULE =
  'id, version_no AS "versionNo", content_json AS "contentJson", rationale, status, proposed_by AS "proposedBy", proposed_at AS "proposedAt", approved_by AS "approvedBy", approved_at AS "approvedAt"';

export const listRules = (tx: Tx): RuleRow[] =>
  many<RuleRow>(tx.prepare(`SELECT ${RULE} FROM sql_rule ORDER BY version_no DESC`).all());
export function getRule(tx: Tx, id: string): RuleRow | undefined {
  const row = tx.prepare(`SELECT ${RULE} FROM sql_rule WHERE id = ?`).get(id);
  return row ? plain<RuleRow>(row) : undefined;
}
/** The approved version in force: the highest approved version number. */
export function latestApprovedRule(tx: Tx): RuleRow {
  const row = tx
    .prepare(
      `SELECT ${RULE} FROM sql_rule WHERE status = 'approved' ORDER BY version_no DESC LIMIT 1`,
    )
    .get();
  return plain<RuleRow>(row);
}
export const nextRuleVersionNo = (tx: Tx): number =>
  ((tx.prepare("SELECT COALESCE(MAX(version_no), 0) AS n FROM sql_rule").get() as { n: number })
    .n ?? 0) + 1;
export function insertRule(tx: Tx, r: RuleRow): void {
  tx.prepare(
    "INSERT INTO sql_rule (id, version_no, content_json, rationale, status, proposed_by, proposed_at, approved_by, approved_at) VALUES (?,?,?,?,?,?,?,?,?)",
  ).run(
    r.id,
    r.versionNo,
    r.contentJson,
    r.rationale,
    r.status,
    r.proposedBy,
    r.proposedAt,
    r.approvedBy,
    r.approvedAt,
  );
}
export function approveRuleRow(tx: Tx, id: string, by: string, at: string): void {
  tx.prepare(
    "UPDATE sql_rule SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ? AND status = 'proposed'",
  ).run(by, at, id);
}

// ---- evaluations ------------------------------------------------------------------------------
export interface EvaluationRow {
  id: string;
  qualificationId: string;
  ruleId: string;
  ruleVersionNo: number;
  offerKey: string;
  sqlMet: boolean;
  conditionsJson: string;
  factsReadJson: string;
  trigger: "fact_change" | "rule_change" | "read";
  evaluatedBy: string | null;
  evaluatedAt: string;
}
const EVALUATION =
  'id, qualification_id AS "qualificationId", rule_id AS "ruleId", rule_version_no AS "ruleVersionNo", offer_key AS "offerKey", sql_met AS "sqlMet", conditions_json AS "conditionsJson", facts_read_json AS "factsReadJson", trigger, evaluated_by AS "evaluatedBy", evaluated_at AS "evaluatedAt"';
const evaluationRow = (row: unknown): EvaluationRow => {
  const r = plain<Omit<EvaluationRow, "sqlMet"> & { sqlMet: number }>(row);
  return { ...r, sqlMet: r.sqlMet === 1 };
};

export function insertEvaluation(tx: Tx, e: EvaluationRow): void {
  tx.prepare(
    "INSERT INTO qualification_evaluation (id, qualification_id, rule_id, rule_version_no, offer_key, sql_met, conditions_json, facts_read_json, trigger, evaluated_by, evaluated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  ).run(
    e.id,
    e.qualificationId,
    e.ruleId,
    e.ruleVersionNo,
    e.offerKey,
    e.sqlMet ? 1 : 0,
    e.conditionsJson,
    e.factsReadJson,
    e.trigger,
    e.evaluatedBy,
    e.evaluatedAt,
  );
}
export function latestEvaluation(tx: Tx, qualificationId: string): EvaluationRow | undefined {
  const row = tx
    .prepare(
      `SELECT ${EVALUATION} FROM qualification_evaluation WHERE qualification_id = ? ORDER BY rowid DESC LIMIT 1`,
    )
    .get(qualificationId);
  return row ? evaluationRow(row) : undefined;
}
export function getEvaluation(tx: Tx, id: string): EvaluationRow | undefined {
  const row = tx.prepare(`SELECT ${EVALUATION} FROM qualification_evaluation WHERE id = ?`).get(id);
  return row ? evaluationRow(row) : undefined;
}
/** The latest evaluation of every qualification, for the list. */
export function latestEvaluations(tx: Tx): Map<string, EvaluationRow> {
  const rows = tx
    .prepare(
      `SELECT ${EVALUATION} FROM qualification_evaluation e WHERE rowid = (SELECT MAX(rowid) FROM qualification_evaluation WHERE qualification_id = e.qualification_id)`,
    )
    .all();
  return new Map(rows.map((r) => [evaluationRow(r).qualificationId, evaluationRow(r)]));
}

// ---- outcomes ---------------------------------------------------------------------------------
export interface OutcomeRow {
  id: string;
  qualificationId: string;
  outcome: "qualified" | "not_qualified" | "defer";
  reasonKey: string | null;
  notes: string | null;
  revisitOn: string | null;
  evaluationId: string;
  sqlMet: boolean;
  changeReason: string | null;
  recordedBy: string;
  recordedAt: string;
}
const OUTCOME =
  'id, qualification_id AS "qualificationId", outcome, reason_key AS "reasonKey", notes, revisit_on AS "revisitOn", evaluation_id AS "evaluationId", sql_met AS "sqlMet", change_reason AS "changeReason", recorded_by AS "recordedBy", recorded_at AS "recordedAt"';
const outcomeRow = (row: unknown): OutcomeRow => {
  const r = plain<Omit<OutcomeRow, "sqlMet"> & { sqlMet: number }>(row);
  return { ...r, sqlMet: r.sqlMet === 1 };
};
export const listOutcomes = (tx: Tx, qualificationId: string): OutcomeRow[] =>
  tx
    .prepare(
      `SELECT ${OUTCOME} FROM qualification_outcome WHERE qualification_id = ? ORDER BY rowid`,
    )
    .all(qualificationId)
    .map(outcomeRow);
export function insertOutcome(tx: Tx, o: OutcomeRow): void {
  tx.prepare(
    "INSERT INTO qualification_outcome (id, qualification_id, outcome, reason_key, notes, revisit_on, evaluation_id, sql_met, change_reason, recorded_by, recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  ).run(
    o.id,
    o.qualificationId,
    o.outcome,
    o.reasonKey,
    o.notes,
    o.revisitOn,
    o.evaluationId,
    o.sqlMet ? 1 : 0,
    o.changeReason,
    o.recordedBy,
    o.recordedAt,
  );
}
/** The latest outcome of every qualification, for the list. */
export function latestOutcomes(tx: Tx): Map<string, OutcomeRow> {
  const rows = tx
    .prepare(
      `SELECT ${OUTCOME} FROM qualification_outcome o WHERE rowid = (SELECT MAX(rowid) FROM qualification_outcome WHERE qualification_id = o.qualification_id)`,
    )
    .all();
  return new Map(rows.map((r) => [outcomeRow(r).qualificationId, outcomeRow(r)]));
}

// ---- scoping calls ----------------------------------------------------------------------------
export interface ScopingCallRow {
  id: string;
  qualificationId: string;
  calledOn: string;
  attendees: string;
  note: string | null;
  recordedBy: string;
  recordedAt: string;
}
export function insertScopingCall(tx: Tx, c: ScopingCallRow): void {
  tx.prepare(
    "INSERT INTO scoping_call (id, qualification_id, called_on, attendees, note, recorded_by, recorded_at) VALUES (?,?,?,?,?,?,?)",
  ).run(c.id, c.qualificationId, c.calledOn, c.attendees, c.note, c.recordedBy, c.recordedAt);
}
export const hasScopingCall = (tx: Tx, qualificationId: string): boolean =>
  tx.prepare("SELECT 1 FROM scoping_call WHERE qualification_id = ?").get(qualificationId) !==
  undefined;

// ---- assistant drafts -------------------------------------------------------------------------
export interface AssessmentRow {
  id: string;
  qualificationId: string;
  evaluationId: string;
  verdict: "qualified" | "not_qualified" | "defer";
  contentJson: string;
  ruleConflict: boolean;
  injectionFlagged: boolean;
  aiInvocationId: string;
  model: string;
  promptVersion: string;
  schemaVersion: string;
  confidence: "low" | "medium" | "high";
  rationale: string;
  reviewStatus: "unreviewed" | "accepted" | "dismissed";
  acceptedDimensionsJson: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdBy: string;
  createdAt: string;
}
const ASSESSMENT =
  'id, qualification_id AS "qualificationId", evaluation_id AS "evaluationId", verdict, content_json AS "contentJson", rule_conflict AS "ruleConflict", injection_flagged AS "injectionFlagged", ai_invocation_id AS "aiInvocationId", model, prompt_version AS "promptVersion", schema_version AS "schemaVersion", confidence, rationale, review_status AS "reviewStatus", accepted_dimensions_json AS "acceptedDimensionsJson", reviewed_by AS "reviewedBy", reviewed_at AS "reviewedAt", created_by AS "createdBy", created_at AS "createdAt"';
const assessmentRow = (row: unknown): AssessmentRow => {
  const r = plain<
    Omit<AssessmentRow, "ruleConflict" | "injectionFlagged"> & {
      ruleConflict: number;
      injectionFlagged: number;
    }
  >(row);
  return { ...r, ruleConflict: r.ruleConflict === 1, injectionFlagged: r.injectionFlagged === 1 };
};
export function insertAssessment(tx: Tx, a: AssessmentRow): void {
  tx.prepare(
    "INSERT INTO qualification_assessment (id, qualification_id, evaluation_id, verdict, content_json, rule_conflict, injection_flagged, ai_invocation_id, model, prompt_version, schema_version, confidence, rationale, review_status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  ).run(
    a.id,
    a.qualificationId,
    a.evaluationId,
    a.verdict,
    a.contentJson,
    a.ruleConflict ? 1 : 0,
    a.injectionFlagged ? 1 : 0,
    a.aiInvocationId,
    a.model,
    a.promptVersion,
    a.schemaVersion,
    a.confidence,
    a.rationale,
    "unreviewed",
    a.createdBy,
    a.createdAt,
  );
}
export function getAssessment(tx: Tx, id: string): AssessmentRow | undefined {
  const row = tx.prepare(`SELECT ${ASSESSMENT} FROM qualification_assessment WHERE id = ?`).get(id);
  return row ? assessmentRow(row) : undefined;
}
export const listAssessments = (tx: Tx, qualificationId: string): AssessmentRow[] =>
  tx
    .prepare(
      `SELECT ${ASSESSMENT} FROM qualification_assessment WHERE qualification_id = ? ORDER BY rowid DESC`,
    )
    .all(qualificationId)
    .map(assessmentRow);
export function reviewAssessment(
  tx: Tx,
  id: string,
  review: {
    status: "accepted" | "dismissed";
    dimensionsJson: string | null;
    by: string;
    at: string;
  },
): void {
  tx.prepare(
    "UPDATE qualification_assessment SET review_status = ?, accepted_dimensions_json = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?",
  ).run(review.status, review.dimensionsJson, review.by, review.at, id);
}
/** Facts changed since a draft was made. */
export function factsChangedSince(tx: Tx, qualificationId: string, at: string): boolean {
  return (
    tx
      .prepare(
        "SELECT 1 FROM qualification_fact WHERE qualification_id = ? AND updated_at > ? LIMIT 1",
      )
      .get(qualificationId, at) !== undefined
  );
}

/** How many different rule versions this qualification has been evaluated under. */
export const evaluatedRuleVersions = (tx: Tx, qualificationId: string): number =>
  (
    tx
      .prepare(
        "SELECT COUNT(DISTINCT rule_version_no) AS n FROM qualification_evaluation WHERE qualification_id = ?",
      )
      .get(qualificationId) as { n: number }
  ).n;
