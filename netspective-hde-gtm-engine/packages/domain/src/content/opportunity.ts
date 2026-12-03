// Content opportunity rules (feature 009, research R-02). Pure: the caller reads the facts and passes them
// in. An opportunity rests on a validated, current hypothesis or on a cluster of at least three approved,
// current signals of one type; the ICP must be active and the offer available. Themes are never sources.

export type OpportunityStatus = "idea" | "drafting" | "in_review" | "approved" | "retired";
export const OPPORTUNITY_STATUSES: readonly OpportunityStatus[] = [
  "idea",
  "drafting",
  "in_review",
  "approved",
  "retired",
];

export interface OpportunitySource {
  kind: "hypothesis" | "signal" | "evidence";
  refId: string;
  role: "supporting" | "contradicting";
}

export interface SourceFacts {
  hypotheses: Record<
    string,
    { status: string | null; stale: boolean; acceptance: string } | undefined
  >;
  signals: Record<string, { approved: boolean; current: boolean; typeKey: string } | undefined>;
  icpActive: boolean;
  offer: { active: boolean; capacityAvailable: boolean; alternativeOfferId?: string | null };
}

export type OpportunityCode =
  | "source_not_validated"
  | "source_stale"
  | "source_unknown"
  | "signal_not_current"
  | "cluster_too_small"
  | "opportunity_source_invalid"
  | "icp_not_active"
  | "offer_unavailable";

export interface SourceDecision {
  ok: boolean;
  codes: OpportunityCode[];
  /** The catalogue's alternative when the offer is unavailable. */
  alternativeOfferId: string | null;
}

export const CLUSTER_MIN = 3;

export function validateOpportunitySources(
  sources: readonly OpportunitySource[],
  facts: SourceFacts,
): SourceDecision {
  const codes = new Set<OpportunityCode>();
  const supporting = sources.filter((s) => s.role === "supporting");

  let hypothesisOk = false;
  for (const s of supporting.filter((x) => x.kind === "hypothesis")) {
    const h = facts.hypotheses[s.refId];
    if (!h || h.acceptance !== "accepted") codes.add(h ? "source_not_validated" : "source_unknown");
    else if (h.status !== "validated") codes.add("source_not_validated");
    else if (h.stale) codes.add("source_stale");
    else hypothesisOk = true;
  }

  const signalSources = supporting.filter((x) => x.kind === "signal");
  const usableByType = new Map<string, number>();
  for (const s of signalSources) {
    const sig = facts.signals[s.refId];
    if (!sig) codes.add("source_unknown");
    else if (!sig.approved || !sig.current) codes.add("signal_not_current");
    else usableByType.set(sig.typeKey, (usableByType.get(sig.typeKey) ?? 0) + 1);
  }
  const clusterOk = [...usableByType.values()].some((n) => n >= CLUSTER_MIN);
  if (signalSources.length > 0 && !clusterOk && !hypothesisOk) codes.add("cluster_too_small");

  const grounded = hypothesisOk || clusterOk;
  if (!grounded && codes.size === 0) codes.add("opportunity_source_invalid");
  if (grounded) {
    // A usable source is enough; the unusable extras are dropped from the refusal.
    for (const c of [
      "source_not_validated",
      "source_stale",
      "signal_not_current",
      "cluster_too_small",
      "source_unknown",
    ] as const) {
      codes.delete(c);
    }
  }
  if (!facts.icpActive) codes.add("icp_not_active");
  if (!facts.offer.active || !facts.offer.capacityAvailable) codes.add("offer_unavailable");
  return {
    ok: codes.size === 0,
    codes: [...codes],
    alternativeOfferId: codes.has("offer_unavailable")
      ? (facts.offer.alternativeOfferId ?? null)
      : null,
  };
}

const MOVES: Record<OpportunityStatus, readonly OpportunityStatus[]> = {
  idea: ["drafting", "retired"],
  drafting: ["in_review", "retired"],
  in_review: ["approved", "drafting", "retired"],
  approved: ["retired"],
  retired: [],
};

export type TransitionCode = "transition_not_allowed" | "reason_required" | "opportunity_retired";

export function opportunityTransition(
  from: OpportunityStatus,
  to: OpportunityStatus,
  reason: string | null | undefined,
): { ok: true } | { ok: false; code: TransitionCode } {
  if (from === "retired") return { ok: false, code: "opportunity_retired" };
  if (!MOVES[from].includes(to)) return { ok: false, code: "transition_not_allowed" };
  if (to === "retired" && !(reason && reason.trim().length >= 3)) {
    return { ok: false, code: "reason_required" };
  }
  return { ok: true };
}

/** Flags computed on read: a source that has since gone stale or been rejected, an offer or ICP that lapsed. */
export function opportunityFlags(
  sources: readonly OpportunitySource[],
  facts: SourceFacts,
): ("source_stale" | "source_rejected" | "offer_unavailable" | "icp_not_active")[] {
  const flags = new Set<
    "source_stale" | "source_rejected" | "offer_unavailable" | "icp_not_active"
  >();
  for (const s of sources.filter((x) => x.role === "supporting")) {
    if (s.kind === "hypothesis") {
      const h = facts.hypotheses[s.refId];
      if (h?.status === "rejected") flags.add("source_rejected");
      else if (!h || h.stale) flags.add("source_stale");
    } else if (s.kind === "signal") {
      const sig = facts.signals[s.refId];
      if (!sig || !sig.approved) flags.add("source_rejected");
      else if (!sig.current) flags.add("source_stale");
    }
  }
  if (!facts.offer.active || !facts.offer.capacityAvailable) flags.add("offer_unavailable");
  if (!facts.icpActive) flags.add("icp_not_active");
  return [...flags];
}
