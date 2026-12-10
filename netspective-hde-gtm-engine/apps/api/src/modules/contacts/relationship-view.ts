import type { Tx } from "@gtm/db";

// The relationship as the contacts contract shows it (shared by the stakeholder and record routes).

export interface RelRow {
  id: string;
  account_id: string;
  contact_id: string;
  title_stated: string | null;
  department: string | null;
  role_inferred: string | null;
  role_confirmed: string | null;
  authority_status: "unconfirmed" | "confirmed";
  started_at: string;
  ended_at: string | null;
  end_reason: string | null;
}

export function relationshipOf(tx: Tx, r: RelRow) {
  const evidenceIds = (
    tx
      .prepare(
        "SELECT evidence_id FROM relationship_evidence WHERE relationship_id = ? ORDER BY evidence_id",
      )
      .all(r.id) as { evidence_id: string }[]
  ).map((e) => e.evidence_id);
  return {
    id: r.id,
    accountId: r.account_id,
    contactId: r.contact_id,
    titleStated: r.title_stated ?? "",
    ...(r.department ? { department: r.department } : {}),
    roleInferred: r.role_inferred,
    roleConfirmed: r.role_confirmed,
    authorityStatus: r.authority_status,
    evidenceIds,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    endReason: r.end_reason,
  };
}

export const REL_COLS =
  "id, account_id, contact_id, title_stated, department, role_inferred, role_confirmed, authority_status, started_at, ended_at, end_reason";
