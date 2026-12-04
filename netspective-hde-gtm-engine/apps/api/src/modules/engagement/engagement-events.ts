import type { Tx } from "@gtm/db";
import {
  ENGAGEMENT_WEIGHTS_VERSION,
  toEngagementRecordedPayload,
  weightOf,
  type EngagementKind,
} from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { writeOutbox } from "../../platform/events/outbox.js";

// Writes one engagement event (feature 010, research R-13): weighed by the current table, unique per source
// and kind (a repeat is ignored), with `engagement.recorded` in the same transaction. Identifiers only.

export interface EngagementInput {
  accountId: string;
  contactId: string | null;
  kind: EngagementKind;
  sourceType: "outbox" | "webhook" | "reply";
  sourceRef: string;
  occurredAt: string;
}

export function recordEngagement(tx: Tx, e: EngagementInput, now: () => Date): string | null {
  const w = weightOf(e.kind);
  const id = uuidv7();
  const inserted = tx
    .prepare(
      `INSERT OR IGNORE INTO engagement_event (id, account_id, contact_id, category, kind, strength, reliable,
         weights_version, source_type, source_ref, occurred_at, recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      id,
      e.accountId,
      e.contactId,
      w.category,
      e.kind,
      w.strength,
      w.reliable ? 1 : 0,
      ENGAGEMENT_WEIGHTS_VERSION,
      e.sourceType,
      e.sourceRef,
      e.occurredAt || now().toISOString(),
      now().toISOString(),
    );
  if (inserted.changes !== 1) return null;
  writeOutbox(
    tx,
    {
      type: "engagement.recorded",
      actor: { id: null, type: "system" },
      correlation_id: null,
      causation_id: null,
      idempotency_key: null,
      provenance: { source: "engagement" },
      payload: toEngagementRecordedPayload({
        engagement_event_id: id,
        account_id: e.accountId,
        kind: e.kind,
        category: w.category,
      }),
    },
    now,
  );
  return id;
}
