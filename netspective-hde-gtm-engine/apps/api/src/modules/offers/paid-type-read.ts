import type { Tx } from "@gtm/db";

// A read-only view of a paid engagement type for the opportunities module (feature 008). No permission
// check: the caller checks. No price, fee or staffing figure exists on the type.

export interface PaidEngagementTypeFacts {
  key: string;
  name: string;
  status: "active" | "inactive";
  active: boolean;
}

export function paidEngagementType(tx: Tx, key: string): PaidEngagementTypeFacts | null {
  const row = tx
    .prepare("SELECT key, name, status FROM paid_engagement_type WHERE key = ?")
    .get(key) as { key: string; name: string; status: "active" | "inactive" } | undefined;
  if (!row) return null;
  return { key: row.key, name: row.name, status: row.status, active: row.status === "active" };
}
