import type { Tx } from "@gtm/db";
import { toContentApprovedPayload } from "@gtm/domain";
import type { CatalogueActor } from "../../platform/catalogue.js";
import { writeOutbox } from "../../platform/events/outbox.js";

// Outbox events of the content module (feature 009). Identifiers only, written in the same transaction as
// the change they announce.

export function emitContentApproved(
  tx: Tx,
  actor: CatalogueActor,
  p: { assetId: string; versionNo: number; opportunityId: string },
): void {
  writeOutbox(
    tx,
    {
      type: "content.approved",
      actor: { id: actor.userId, type: actor.actorType },
      correlation_id: actor.correlationId,
      causation_id: null,
      idempotency_key: null,
      provenance: { source: "content" },
      payload: toContentApprovedPayload({
        content_asset_id: p.assetId,
        version_no: p.versionNo,
        opportunity_id: p.opportunityId,
      }),
    },
    actor.now,
  );
}
