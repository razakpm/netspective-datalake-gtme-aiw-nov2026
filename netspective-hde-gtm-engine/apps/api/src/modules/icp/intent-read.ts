import type { Tx } from "@gtm/db";
import { latestAssessments } from "./repository.js";

// Read-only ICP facts for the intent module (feature 011, research R-01). No permission check: the caller checks.

/** The latest fit assessment per ICP: id, ICP, status and when it was assessed. */
export function latestFitAssessments(
  tx: Tx,
  accountId: string,
): { id: string; icp: "icp1" | "icp2"; status: string; assessedAt: string }[] {
  return latestAssessments(tx, accountId).map((a) => ({
    id: a.id,
    icp: a.icp,
    status: a.status,
    assessedAt: a.assessedAt,
  }));
}
