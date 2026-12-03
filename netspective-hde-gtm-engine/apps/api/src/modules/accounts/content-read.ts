import type { Tx } from "@gtm/db";
import { checkSuppression } from "../contacts/index.js";

// Read-only account facts for feature 009 (research R-01): the name, the recorded country and whether the
// account is suppressed. No permission check and no change. A merged account reads as its survivor.

export interface AccountFacts {
  id: string;
  name: string;
  /** ISO 3166-1 alpha-2, or null when not recorded. */
  country: string | null;
  suppressed: boolean;
}

export function accountFacts(tx: Tx, accountId: string): AccountFacts | null {
  let row = tx
    .prepare("SELECT id, name, country, merged_into FROM account WHERE id = ?")
    .get(accountId) as
    { id: string; name: string; country: string | null; merged_into: string | null } | undefined;
  for (let hops = 0; row?.merged_into && hops < 10; hops++) {
    row = tx
      .prepare("SELECT id, name, country, merged_into FROM account WHERE id = ?")
      .get(row.merged_into) as typeof row;
  }
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    country: row.country,
    suppressed: checkSuppression(tx, { accountId: row.id }).suppressed,
  };
}
