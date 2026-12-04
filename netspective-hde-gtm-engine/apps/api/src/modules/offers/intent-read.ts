import type { Tx } from "@gtm/db";

// Read-only offer identities for the intent module (feature 011): offer key to offer id. No permission check.
export function offerIdsByKey(tx: Tx): Record<string, string> {
  return Object.fromEntries(
    (
      tx.prepare("SELECT key, id FROM engagement_offer ORDER BY number").all() as {
        key: string;
        id: string;
      }[]
    ).map((r) => [r.key, r.id]),
  );
}
