import type { Tx } from "@gtm/db";
import type { Permission } from "@gtm/domain";
import {
  CatalogueRefusal,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { recordAudit } from "../audit/index.js";

// Shared by the pipeline services (feature 012): who may act, refusals with codes, and the audit record of a
// change. The audit record carries identifiers, stages and codes only: never a note, a reason text, an amount or
// a name. AI and system actors are refused every manual move, value, decision and target change (FR-009).

export type PipelineActor = CatalogueActor;

/** 403 `human_required` for an AI or system actor; 403 `forbidden` for a person without the permission. */
export function requireHuman(actor: CatalogueActor, permission: Permission): void {
  if (actor.actorType !== "human") {
    throw new CatalogueRefusal(
      403,
      "Not permitted",
      ["human_required"],
      [],
      "Only a person can do this.",
    );
  }
  requirePermission(actor, permission);
}

export const notFound = (code: string, what: string): CatalogueRefusal =>
  new CatalogueRefusal(404, "Not found", [code], [], `No such ${what}.`);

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

/** The system actor used by the watcher and the ingestion. */
export const systemActor = (now?: () => Date): CatalogueActor => ({
  userId: null,
  actorType: "system",
  correlationId: null,
  permissions: [],
  now,
});
