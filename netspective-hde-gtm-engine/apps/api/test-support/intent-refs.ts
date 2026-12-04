import type { SqliteDatabase } from "@gtm/db";

// Resolves an intent evidence reference to its stored record (feature 011, SC-003).
const TABLE: Record<string, string> = {
  account: "account",
  signal: "signal",
  hypothesis: "account_hypothesis",
  icp_assessment: "icp_fit_assessment",
  qualification_fact: "qualification_fact",
  evaluation: "qualification_evaluation",
  workshop: "workshop",
  engagement_event: "engagement_event",
  offer: "engagement_offer",
  capacity: "engagement_offer",
  recommendation: "offer_recommendation",
  suppression: "suppression_record",
  extract: "reply_extract",
};

export function resolves(db: SqliteDatabase, ref: { kind: string; id: string }): boolean {
  const table = TABLE[ref.kind];
  return (
    table !== undefined &&
    db.raw.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(ref.id) !== undefined
  );
}
