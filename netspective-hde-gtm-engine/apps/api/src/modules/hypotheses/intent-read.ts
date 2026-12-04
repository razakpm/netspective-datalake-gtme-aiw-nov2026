import type { Tx } from "@gtm/db";

// Read-only hypothesis facts for the intent module (feature 011). The statement is the hypothesis's own
// approved wording, given to the assistant as evidence data. No permission check.

export function hypothesisTexts(
  tx: Tx,
  ids: readonly string[],
): { id: string; statement: string; category: string; updatedAt: string }[] {
  if (ids.length === 0) return [];
  return (
    tx
      .prepare(
        `SELECT id, statement, category, updated_at FROM account_hypothesis
         WHERE id IN (${ids.map(() => "?").join(",")}) ORDER BY id`,
      )
      .all(...ids) as { id: string; statement: string; category: string; updated_at: string }[]
  ).map((r) => ({
    id: r.id,
    statement: r.statement,
    category: r.category,
    updatedAt: r.updated_at,
  }));
}
