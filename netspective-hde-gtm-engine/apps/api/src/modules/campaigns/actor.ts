import type { Tx } from "@gtm/db";
import { CatalogueRefusal, nowOf, type CatalogueActor } from "../../platform/catalogue.js";
import { recordAudit } from "../audit/index.js";

// Shared by the campaigns services (feature 009): refusals with codes, a stale copy, and the audit record of a
// change. Audit records carry identifiers, states and codes only: never an address, a subject, a body, a
// name or a note.

export const notFound = (code: string, what: string): CatalogueRefusal =>
  new CatalogueRefusal(404, "Not found", [code], [], `No such ${what}.`);

export const staleVersion = (): CatalogueRefusal =>
  new CatalogueRefusal(
    409,
    "Changed by someone else",
    ["stale_version"],
    [],
    "Someone else changed this. Reload and try again.",
  );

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
