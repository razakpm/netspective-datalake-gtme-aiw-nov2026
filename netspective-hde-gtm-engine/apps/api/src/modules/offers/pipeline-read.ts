import type { Tx } from "@gtm/db";

// Read-only offer identities for the pipeline and analytics modules (feature 012). No permission check.
// Capacity used and limit come from `CapacityService.capacityStatus`, which analytics receives from the composition.

/** The analytics key of an offer: its stable id (`offer-1`), or null when no such offer exists. */
export function offerKeyById(tx: Tx, offerId: string): string | null {
  const r = tx.prepare("SELECT id FROM engagement_offer WHERE id = ?").get(offerId) as
    { id: string } | undefined;
  return r?.id ?? null;
}

export function offerKeys(tx: Tx): { id: string; key: string; number: number }[] {
  return tx.prepare("SELECT id, key, number FROM engagement_offer ORDER BY number").all() as {
    id: string;
    key: string;
    number: number;
  }[];
}

/** The offer a routing recommendation recommended (null for "research" or "no action"). */
export function recommendationOffer(tx: Tx, recommendationId: string): string | null {
  const r = tx
    .prepare("SELECT offer_id FROM offer_recommendation WHERE id = ?")
    .get(recommendationId) as { offer_id: string | null } | undefined;
  return r?.offer_id ?? null;
}
