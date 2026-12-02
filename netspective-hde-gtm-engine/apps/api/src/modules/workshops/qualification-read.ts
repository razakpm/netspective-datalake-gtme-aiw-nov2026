import type { Tx } from "@gtm/db";
import type { WorkshopState } from "@gtm/domain";
import { getWorkshop, listFindings, listWorkshops } from "./repository.js";

// Read-only views of a workshop for the qualification module (feature 008, research R-01). No permission
// check: the caller checks. The offer "key" is the stable offer id ("offer-1", "offer-6"), which is what
// the rule set is keyed by.

export interface WorkshopForQualification {
  id: string;
  offerId: string;
  offerKey: string;
  accountId: string;
  contactId: string;
  state: WorkshopState;
  sessionDate: string | null;
}

export function workshopForQualification(
  tx: Tx,
  workshopId: string,
): WorkshopForQualification | null {
  const w = getWorkshop(tx, workshopId);
  if (!w) return null;
  return {
    id: w.id,
    offerId: w.offerId,
    offerKey: w.offerId,
    accountId: w.accountId,
    contactId: w.contactId,
    state: w.state,
    sessionDate: w.sessionDate,
  };
}

export interface FinalisedFindings {
  versionNo: number;
  kind: "offer_1" | "offer_6";
  content: unknown;
  /** Offer 6 only: the draft Input Audit scope the workshop recorded. */
  inputAuditScope: { useCase: string; sources: string[] } | null;
}

export function finalisedFindings(tx: Tx, workshopId: string): FinalisedFindings | null {
  const latest = listFindings(tx, workshopId)
    .filter((f) => f.state === "finalised")
    .at(-1);
  if (!latest) return null;
  const content = JSON.parse(latest.contentJson) as {
    inputAuditScope?: { useCase?: string; sources?: string[] };
  };
  const scope = latest.kind === "offer_6" ? content.inputAuditScope : undefined;
  return {
    versionNo: latest.versionNo,
    kind: latest.kind,
    content,
    inputAuditScope: scope ? { useCase: scope.useCase ?? "", sources: scope.sources ?? [] } : null,
  };
}

export interface HeldWorkshop {
  id: string;
  accountId: string;
  sessionDate: string | null;
  state: WorkshopState;
}

const HELD_OR_LATER: readonly WorkshopState[] = ["held", "findings_recorded", "closed"];

export function heldWorkshopsForOffer(tx: Tx, offerId: string): HeldWorkshop[] {
  return listWorkshops(tx)
    .filter((w) => w.offerId === offerId && HELD_OR_LATER.includes(w.state))
    .map((w) => ({ id: w.id, accountId: w.accountId, sessionDate: w.sessionDate, state: w.state }));
}
