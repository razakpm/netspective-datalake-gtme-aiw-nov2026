import type { Tx } from "@gtm/db";
import { CatalogueRefusal, nowOf, type CatalogueActor } from "../../platform/catalogue.js";
import { recordAudit } from "../audit/index.js";
import { getQualification, type QualificationRow } from "./repository.js";

// Shared by the qualification services (feature 008): finding a qualification, refusing a stale copy, a
// refusal with codes, and the audit record of a change. The audit record carries identifiers, statuses and
// codes only: never a name, a note, a reason, a statement or any other text.

export function qualificationOr404(tx: Tx, id: string): QualificationRow {
  const q = getQualification(tx, id);
  if (!q) {
    throw new CatalogueRefusal(
      404,
      "Not found",
      ["unknown_qualification"],
      [],
      "No such qualification.",
    );
  }
  return q;
}

export const notFound = (code: string, what: string): CatalogueRefusal =>
  new CatalogueRefusal(404, "Not found", [code], [], `No such ${what}.`);

export function staleVersion(): CatalogueRefusal {
  return new CatalogueRefusal(
    409,
    "Changed by someone else",
    ["stale_version"],
    [],
    "Someone else changed this. Reload and try again.",
  );
}

export const refuse = (status: number, codes: string[], detail: string): CatalogueRefusal =>
  new CatalogueRefusal(status, "Refused", codes, [], detail);

export function auditChange(
  tx: Tx,
  actor: CatalogueActor,
  action: string,
  entity: { type: string; id: string },
  after: Record<string, unknown>,
  before?: Record<string, unknown>,
): void {
  recordAudit(
    tx,
    {
      actorId: actor.userId,
      actorType: actor.actorType,
      action,
      entityType: entity.type,
      entityId: entity.id,
      outcome: "success",
      ...(before ? { before } : {}),
      after,
      correlationId: actor.correlationId,
    },
    () => nowOf(actor),
  );
}
