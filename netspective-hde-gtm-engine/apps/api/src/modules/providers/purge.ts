import type { SqliteDatabase, Tx } from "@gtm/db";
import { recordAudit } from "../audit/index.js";

// AI invocation retention (task T129, spec FR-053, SC-014). Removes `ai_invocation` rows older than the
// retention period (RETENTION_AI_INVOCATION_MONTHS, 12 by default) and records one audit event with the
// counts. The rows hold metadata only (no prompt, output or reasoning text). A row that another record still
// points to (a draft, explanation or decision that cites the invocation) is kept until that record goes, so no
// stored result loses its provenance; the count kept is in the audit event.

export interface AiInvocationPurgeOptions {
  retentionMonths: number;
  now?: () => Date;
}

/** Tables with a foreign key to ai_invocation, read from the schema so new features are covered. */
function referencingColumns(tx: Tx): { table: string; column: string }[] {
  const tables = tx
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as { name: string }[];
  const out: { table: string; column: string }[] = [];
  for (const { name } of tables) {
    const fks = tx.prepare(`PRAGMA foreign_key_list("${name.replace(/"/g, '""')}")`).all() as {
      table: string;
      from: string;
    }[];
    for (const fk of fks)
      if (fk.table === "ai_invocation") out.push({ table: name, column: fk.from });
  }
  return out;
}

export function purgeAiInvocations(
  db: SqliteDatabase,
  options: AiInvocationPurgeOptions,
): { purged: number; keptReferenced: number; cutoff: string } {
  if (!Number.isInteger(options.retentionMonths) || options.retentionMonths < 1)
    throw new Error("retentionMonths must be a whole number of at least 1");
  const now = options.now ?? (() => new Date());
  const at = now();
  const cutoff = new Date(
    Date.UTC(at.getUTCFullYear(), at.getUTCMonth() - options.retentionMonths, at.getUTCDate()),
  ).toISOString();
  return db.transaction((tx) => {
    const refs = referencingColumns(tx);
    const referenced = refs
      .map((r) => `SELECT "${r.column}" FROM "${r.table}" WHERE "${r.column}" IS NOT NULL`)
      .join(" UNION ");
    const expired = (
      tx.prepare("SELECT count(*) AS c FROM ai_invocation WHERE occurred_at < ?").get(cutoff) as {
        c: number;
      }
    ).c;
    tx.prepare("INSERT INTO ai_invocation_retention_window (before_at) VALUES (?)").run(cutoff);
    const result = tx
      .prepare(
        `DELETE FROM ai_invocation WHERE occurred_at < ?${referenced ? ` AND id NOT IN (${referenced})` : ""}`,
      )
      .run(cutoff);
    tx.prepare("DELETE FROM ai_invocation_retention_window").run();
    const purged = Number(result.changes);
    recordAudit(
      tx,
      {
        actorId: null,
        actorType: "system",
        action: "ai_invocation.purged",
        entityType: "ai_invocation",
        outcome: "success",
        after: { count: purged, kept_referenced: expired - purged, cutoff },
      },
      now,
    );
    return { purged, keptReferenced: expired - purged, cutoff };
  });
}
