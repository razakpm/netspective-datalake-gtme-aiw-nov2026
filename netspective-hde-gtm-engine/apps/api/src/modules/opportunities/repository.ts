import type { Tx } from "@gtm/db";

// Persistence for scope requests and their revisions (feature 008, migration 0026). SQL only.
const plain = <T>(row: unknown): T => ({ ...(row as object) }) as T;

export interface ScopeRequestRow {
  id: string;
  qualificationId: string;
  workshopId: string;
  accountId: string;
  offerId: string;
  engagementTypeKey: string;
  state: "requested" | "withdrawn";
  currentRevisionNo: number;
  lockNo: number;
  createdBy: string;
  createdAt: string;
  withdrawnBy: string | null;
  withdrawnAt: string | null;
  withdrawReason: string | null;
}
const REQUEST =
  'id, qualification_id AS "qualificationId", workshop_id AS "workshopId", account_id AS "accountId", offer_id AS "offerId", engagement_type_key AS "engagementTypeKey", state, current_revision_no AS "currentRevisionNo", lock_no AS "lockNo", created_by AS "createdBy", created_at AS "createdAt", withdrawn_by AS "withdrawnBy", withdrawn_at AS "withdrawnAt", withdraw_reason AS "withdrawReason"';

export interface RevisionRow {
  id: string;
  scopeRequestId: string;
  revisionNo: number;
  formatsJson: string;
  sourcesJson: string;
  sendersJson: string;
  useCase: string;
  environment: string;
  changeReason: string | null;
  evaluationId: string;
  editedBy: string;
  editedAt: string;
}
const REVISION =
  'id, scope_request_id AS "scopeRequestId", revision_no AS "revisionNo", formats_json AS "formatsJson", sources_json AS "sourcesJson", senders_json AS "sendersJson", use_case AS "useCase", environment, change_reason AS "changeReason", evaluation_id AS "evaluationId", edited_by AS "editedBy", edited_at AS "editedAt"';

export function insertScopeRequest(tx: Tx, r: ScopeRequestRow): void {
  tx.prepare(
    "INSERT INTO scope_request (id, qualification_id, workshop_id, account_id, offer_id, engagement_type_key, state, current_revision_no, lock_no, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  ).run(
    r.id,
    r.qualificationId,
    r.workshopId,
    r.accountId,
    r.offerId,
    r.engagementTypeKey,
    r.state,
    r.currentRevisionNo,
    r.lockNo,
    r.createdBy,
    r.createdAt,
  );
}
export function insertRevision(tx: Tx, r: RevisionRow): void {
  tx.prepare(
    "INSERT INTO scope_request_revision (id, scope_request_id, revision_no, formats_json, sources_json, senders_json, use_case, environment, change_reason, evaluation_id, edited_by, edited_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
  ).run(
    r.id,
    r.scopeRequestId,
    r.revisionNo,
    r.formatsJson,
    r.sourcesJson,
    r.sendersJson,
    r.useCase,
    r.environment,
    r.changeReason,
    r.evaluationId,
    r.editedBy,
    r.editedAt,
  );
}
export function getScopeRequest(tx: Tx, id: string): ScopeRequestRow | undefined {
  const row = tx.prepare(`SELECT ${REQUEST} FROM scope_request WHERE id = ?`).get(id);
  return row ? plain<ScopeRequestRow>(row) : undefined;
}
export function listScopeRequests(
  tx: Tx,
  filter: { qualificationId?: string | undefined; state?: string | undefined },
): ScopeRequestRow[] {
  return tx
    .prepare(
      `SELECT ${REQUEST} FROM scope_request WHERE (? IS NULL OR qualification_id = ?) AND (? IS NULL OR state = ?) ORDER BY created_at DESC, rowid DESC LIMIT 200`,
    )
    .all(
      filter.qualificationId ?? null,
      filter.qualificationId ?? null,
      filter.state ?? null,
      filter.state ?? null,
    )
    .map((r) => plain<ScopeRequestRow>(r));
}
export const openRequestFor = (tx: Tx, qualificationId: string): boolean =>
  tx
    .prepare("SELECT 1 FROM scope_request WHERE qualification_id = ? AND state = 'requested'")
    .get(qualificationId) !== undefined;
export const listRevisions = (tx: Tx, scopeRequestId: string): RevisionRow[] =>
  tx
    .prepare(
      `SELECT ${REVISION} FROM scope_request_revision WHERE scope_request_id = ? ORDER BY revision_no`,
    )
    .all(scopeRequestId)
    .map((r) => plain<RevisionRow>(r));
export function moveRevision(
  tx: Tx,
  id: string,
  expectedLockNo: number,
  revisionNo: number,
): boolean {
  const result = tx
    .prepare(
      "UPDATE scope_request SET current_revision_no = ?, lock_no = lock_no + 1 WHERE id = ? AND lock_no = ? AND state = 'requested'",
    )
    .run(revisionNo, id, expectedLockNo);
  return Number(result.changes) === 1;
}
export function withdrawRow(
  tx: Tx,
  id: string,
  expectedLockNo: number,
  w: { by: string; at: string; reason: string },
): boolean {
  const result = tx
    .prepare(
      "UPDATE scope_request SET state = 'withdrawn', withdrawn_by = ?, withdrawn_at = ?, withdraw_reason = ?, lock_no = lock_no + 1 WHERE id = ? AND lock_no = ? AND state = 'requested'",
    )
    .run(w.by, w.at, w.reason, id, expectedLockNo);
  return Number(result.changes) === 1;
}
