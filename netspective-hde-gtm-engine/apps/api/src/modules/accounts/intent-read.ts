import type { Tx } from "@gtm/db";

// Read-only account list for the intent module (feature 011): every account that is not merged into another.
export function listActiveAccountIds(tx: Tx): string[] {
  return (
    tx
      .prepare("SELECT id FROM account WHERE merged_into IS NULL ORDER BY created_at, id")
      .all() as {
      id: string;
    }[]
  ).map((r) => r.id);
}
