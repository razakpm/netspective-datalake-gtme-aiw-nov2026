import type { Tx } from "@gtm/db";

// Read-only qualification facts for the pipeline and analytics modules (feature 012, research R-02, R-04, R-05,
// R-07). Identifiers, codes and times only. No permission check: the caller checks. The latest-outcome and SQL
// facts are in `intent-read.ts` (`accountQualification`) and are reused, not duplicated.

export interface QualificationSource {
  id: string;
  accountId: string;
  offerId: string;
  workshopId: string;
}

export function qualificationSource(tx: Tx, id: string): QualificationSource | null {
  const r = tx
    .prepare("SELECT id, account_id, offer_id, workshop_id FROM qualification WHERE id = ?")
    .get(id) as
    { id: string; account_id: string; offer_id: string; workshop_id: string } | undefined;
  return r
    ? { id: r.id, accountId: r.account_id, offerId: r.offer_id, workshopId: r.workshop_id }
    : null;
}

export interface FactVersion {
  dimension: string;
  versionNo: number;
  status: string;
  recordedAt: string;
}

/** Every version of every fact of a qualification, oldest first (for the old and new status of an event). */
export function factVersions(tx: Tx, qualificationId: string): FactVersion[] {
  return (
    tx
      .prepare(
        `SELECT f.dimension, v.version_no, v.status, v.recorded_at
         FROM qualification_fact f JOIN qualification_fact_version v ON v.fact_id = f.id
         WHERE f.qualification_id = ? ORDER BY v.recorded_at, v.version_no, f.dimension`,
      )
      .all(qualificationId) as {
      dimension: string;
      version_no: number;
      status: string;
      recorded_at: string;
    }[]
  ).map((v) => ({
    dimension: v.dimension,
    versionNo: v.version_no,
    status: v.status,
    recordedAt: v.recorded_at,
  }));
}

/** The qualification outcomes (qualified, not qualified, defer), oldest first. */
export function outcomesOf(
  tx: Tx,
  qualificationId: string,
): { id: string; outcome: string; recordedAt: string }[] {
  return (
    tx
      .prepare(
        "SELECT id, outcome, recorded_at FROM qualification_outcome WHERE qualification_id = ? ORDER BY recorded_at, rowid",
      )
      .all(qualificationId) as { id: string; outcome: string; recorded_at: string }[]
  ).map((o) => ({ id: o.id, outcome: o.outcome, recordedAt: o.recorded_at }));
}

/** Evaluations (rule results), oldest first, with whether the SQL rule was met. */
export function evaluationsOf(
  tx: Tx,
  qualificationId: string,
): { id: string; sqlMet: boolean; evaluatedAt: string }[] {
  return (
    tx
      .prepare(
        "SELECT id, sql_met, evaluated_at FROM qualification_evaluation WHERE qualification_id = ? ORDER BY evaluated_at, rowid",
      )
      .all(qualificationId) as { id: string; sql_met: number; evaluated_at: string }[]
  ).map((e) => ({ id: e.id, sqlMet: e.sql_met === 1, evaluatedAt: e.evaluated_at }));
}

/** Scoping calls of an account (Offer 6), oldest first. */
export function scopingCallsOfAccount(
  tx: Tx,
  accountId: string,
): { id: string; qualificationId: string; calledOn: string; recordedAt: string }[] {
  return (
    tx
      .prepare(
        `SELECT s.id, s.qualification_id, s.called_on, s.recorded_at FROM scoping_call s
         JOIN qualification q ON q.id = s.qualification_id WHERE q.account_id = ? ORDER BY s.recorded_at, s.id`,
      )
      .all(accountId) as {
      id: string;
      qualification_id: string;
      called_on: string;
      recorded_at: string;
    }[]
  ).map((s) => ({
    id: s.id,
    qualificationId: s.qualification_id,
    calledOn: s.called_on,
    recordedAt: s.recorded_at,
  }));
}

/** Scope requests of an account, oldest first. */
export function scopeRequestsOfAccount(
  tx: Tx,
  accountId: string,
): { id: string; qualificationId: string; createdAt: string }[] {
  return (
    tx
      .prepare(
        "SELECT id, qualification_id, created_at FROM scope_request WHERE account_id = ? ORDER BY created_at, id",
      )
      .all(accountId) as { id: string; qualification_id: string; created_at: string }[]
  ).map((s) => ({ id: s.id, qualificationId: s.qualification_id, createdAt: s.created_at }));
}

/** Qualifications of an account with each fact's current status (for the funding-path criterion). */
export function qualificationsOfAccount(
  tx: Tx,
  accountId: string,
): { id: string; offerId: string; workshopId: string; facts: Record<string, string> }[] {
  const qs = tx
    .prepare(
      "SELECT id, offer_id, workshop_id FROM qualification WHERE account_id = ? ORDER BY created_at, id",
    )
    .all(accountId) as { id: string; offer_id: string; workshop_id: string }[];
  return qs.map((q) => ({
    id: q.id,
    offerId: q.offer_id,
    workshopId: q.workshop_id,
    facts: Object.fromEntries(
      (
        tx
          .prepare("SELECT dimension, status FROM qualification_fact WHERE qualification_id = ?")
          .all(q.id) as { dimension: string; status: string }[]
      ).map((f) => [f.dimension, f.status]),
    ),
  }));
}

/** Whether a qualification evidence row is a buyer-side statement (a note a person attests the buyer made). */
export function isBuyerSideEvidence(tx: Tx, evidenceId: string): boolean | null {
  const r = tx
    .prepare("SELECT kind, buyer_side FROM qualification_evidence WHERE id = ?")
    .get(evidenceId) as { kind: string; buyer_side: number | null } | undefined;
  if (!r) return null;
  return r.kind === "note" && r.buyer_side === 1;
}
