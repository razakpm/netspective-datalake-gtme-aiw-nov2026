import type { Tx } from "@gtm/db";
import { needsReview, type FactValue } from "@gtm/domain";
import { contactById, checkSuppression } from "../contacts/index.js";
import { consentWithdrawn } from "../engagement/index.js";
import {
  evidenceFacts,
  evidenceIdsOfQualification,
  evidenceIdsOfVersion,
  listFactVersions,
  type EvidenceFacts,
  type FactHeadRow,
  type FactVersionRow,
} from "./repository.js";

// Read models of facts and evidence (feature 008, contracts/qualification.openapi.yaml). Built when read:
// "needs review" and "suppressed person" are flags, never stored and never a change of status.

export interface EvidenceDto {
  id: string;
  kind: "record" | "note";
  evidenceRefId: string | null;
  note: string | null;
  source: string | null;
  statedByLabel: string | null;
  occurredOn: string | null;
  buyerStatement: boolean;
  flagged: boolean;
  recordedAt: string;
}
export interface FactVersionDto {
  versionNo: number;
  status: string;
  value?: FactValue;
  source: string | null;
  occurredOn: string | null;
  basis: string | null;
  changeReason: string | null;
  viaAssessmentId: string | null;
  evidenceIds: string[];
  recordedBy: string;
  recordedAt: string;
}
export interface FactDto {
  id: string;
  dimension: string;
  status: string;
  value?: FactValue;
  source: string | null;
  occurredOn: string | null;
  basis: string | null;
  lockNo: number;
  needsReview: boolean;
  suppressedPerson?: boolean;
  evidence: EvidenceDto[];
  history: FactVersionDto[];
}

export const evidenceDto = (e: EvidenceFacts): EvidenceDto => ({
  id: e.id,
  kind: e.kind,
  evidenceRefId: e.evidenceRefId,
  note: e.note,
  source: e.source,
  statedByLabel: e.statedByLabel,
  occurredOn: e.occurredOn,
  buyerStatement: e.buyerStatement,
  flagged: e.flagged,
  recordedAt: e.recordedAt,
});

const valueOf = (v: FactVersionRow): FactValue | undefined =>
  v.valueJson ? (JSON.parse(v.valueJson) as FactValue) : undefined;

/** The named contact is suppressed or has withdrawn consent. A flag only: nothing is sent either way. */
function suppressedPerson(tx: Tx, value: FactValue | undefined): boolean | undefined {
  if (!value || !("contactId" in value) || !value.contactId) return undefined;
  const contact = contactById(tx, value.contactId);
  if (!contact) return undefined;
  return (
    checkSuppression(tx, { contactId: contact.id, emailHash: contact.emailHash }).suppressed ||
    consentWithdrawn(tx, { contactId: contact.id, emailHash: contact.emailHash })
  );
}

export function factDto(tx: Tx, head: FactHeadRow): FactDto {
  const versions = listFactVersions(tx, head.id);
  const current = versions.find((v) => v.versionNo === head.currentVersionNo) as FactVersionRow;
  const evidence = evidenceFacts(tx, evidenceIdsOfVersion(tx, current.id));
  const value = valueOf(current);
  const suppressed = suppressedPerson(tx, value);
  return {
    id: head.id,
    dimension: head.dimension,
    status: head.status,
    ...(value ? { value } : {}),
    source: current.source,
    occurredOn: current.occurredOn,
    basis: current.basis,
    lockNo: head.lockNo,
    needsReview: needsReview(evidence),
    ...(suppressed !== undefined ? { suppressedPerson: suppressed } : {}),
    evidence: evidence.map(evidenceDto),
    history: versions.map((v) => {
      const val = valueOf(v);
      return {
        versionNo: v.versionNo,
        status: v.status,
        ...(val ? { value: val } : {}),
        source: v.source,
        occurredOn: v.occurredOn,
        basis: v.basis,
        changeReason: v.changeReason,
        viaAssessmentId: v.viaAssessmentId,
        evidenceIds: evidenceIdsOfVersion(tx, v.id),
        recordedBy: v.recordedBy,
        recordedAt: v.recordedAt,
      };
    }),
  };
}

export const allEvidence = (tx: Tx, qualificationId: string): EvidenceDto[] =>
  evidenceFacts(tx, evidenceIdsOfQualification(tx, qualificationId)).map(evidenceDto);
