import type { Tx } from "@gtm/db";
import { toScopeRequestedPayload, type ActorType } from "@gtm/domain";
import { writeOutbox } from "../../platform/events/outbox.js";

// Outbox event of the opportunities module (feature 008). Identifiers only.
interface Ctx {
  userId: string | null;
  actorType: ActorType;
  correlationId: string | null;
  now?: (() => Date) | undefined;
}

export function emitScopeRequested(
  tx: Tx,
  c: Ctx,
  s: {
    scopeRequestId: string;
    qualificationId: string;
    offerId: string;
    engagementTypeKey: string;
  },
): void {
  writeOutbox(
    tx,
    {
      type: "scope.requested",
      actor: { id: c.userId, type: c.actorType },
      correlation_id: c.correlationId,
      causation_id: null,
      idempotency_key: null,
      provenance: { source: "opportunities" },
      payload: toScopeRequestedPayload({
        scope_request_id: s.scopeRequestId,
        qualification_id: s.qualificationId,
        offer_id: s.offerId,
        engagement_type_key: s.engagementTypeKey,
      }),
    },
    c.now,
  );
}
