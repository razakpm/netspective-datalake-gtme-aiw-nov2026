import type { Tx } from "@gtm/db";
import { isCurrentEvidence, isStaleDue, type HypothesisStatus } from "@gtm/domain";
import { anchorFor, evidenceView } from "./evidence.js";
import { getHypothesis } from "./repository.js";

// Read-only view of one hypothesis for feature 009 content opportunities and recipient rationale (research
// R-01). No permission check and no change: the caller has already checked its own permission.

export interface HypothesisForContent {
  id: string;
  accountId: string;
  category: string;
  statement: string;
  acceptance: "proposed" | "accepted" | "dismissed";
  status: HypothesisStatus | null;
  /** The status with staleness applied now (feature 004 rule: open statuses only). */
  effectiveStatus: HypothesisStatus | null;
  /**
   * Not current for content: stale by the feature 004 rule, or no supporting signal counts as current evidence
   * now (a validated hypothesis is never marked stale by status, so its evidence decides).
   */
  stale: boolean;
  band: "low" | "medium" | "high";
  supportingSignalIds: string[];
  /** Supporting signals that count as current evidence now. */
  currentSupportingSignalIds: string[];
  contradictingSignalIds: string[];
}

export function hypothesisForContent(
  tx: Tx,
  id: string,
  now: Date,
  staleDays = 90,
): HypothesisForContent | null {
  const h = getHypothesis(tx, id);
  if (!h) return null;
  const view = evidenceView(tx, h.id, now);
  const staleDue =
    h.acceptance === "accepted" &&
    h.status !== null &&
    (h.status === "stale" ||
      isStaleDue({ status: h.status, anchor: anchorFor(h, view), now, staleDays }));
  const links = tx
    .prepare(
      "SELECT signal_id, role FROM hypothesis_evidence WHERE hypothesis_id = ? ORDER BY signal_id",
    )
    .all(h.id) as { signal_id: string; role: "supporting" | "contradictory" }[];
  const supporting = links.filter((l) => l.role === "supporting").map((l) => l.signal_id);
  const currentIds = supporting.filter((signalId) => isCurrentSignal(tx, signalId, now));
  const stale = staleDue || currentIds.length === 0;
  return {
    id: h.id,
    accountId: h.account_id,
    category: h.category,
    statement: h.statement,
    acceptance: h.acceptance,
    status: h.status,
    effectiveStatus: staleDue ? "stale" : h.status,
    stale,
    band: h.confidence_band,
    supportingSignalIds: supporting,
    currentSupportingSignalIds: currentIds,
    contradictingSignalIds: links.filter((l) => l.role === "contradictory").map((l) => l.signal_id),
  };
}

function isCurrentSignal(tx: Tx, signalId: string, now: Date): boolean {
  const s = tx
    .prepare("SELECT review_status, fresh_until, purged_at, retain_until FROM signal WHERE id = ?")
    .get(signalId) as
    | {
        review_status: "pending" | "approved" | "rejected" | "contradictory";
        fresh_until: string;
        purged_at: string | null;
        retain_until: string;
      }
    | undefined;
  if (!s) return false;
  const purged = s.purged_at !== null || s.retain_until <= now.toISOString();
  return isCurrentEvidence(
    { reviewStatus: s.review_status, freshUntil: s.fresh_until, purged },
    now,
  );
}
