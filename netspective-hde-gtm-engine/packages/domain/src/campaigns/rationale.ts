// "Why this person, why this offer, why now, and what would change it" (feature 009, research R-09;
// constitution XII). Pure, from fixed templates over stored facts; never a model. The result is stored with
// the recipient and never changes afterwards.

export const RATIONALE_RULE_VERSION = "rationale-1";

export interface RationalePart {
  text: string;
  evidenceRefs: string[];
  contradictingRefs: string[];
}
export interface Rationale {
  person: RationalePart;
  offer: RationalePart;
  now: RationalePart;
  wouldChange: RationalePart;
}

export interface RationaleFacts {
  contact: { id: string; buyerRole: string | null; roleLabel?: string | null };
  account: { id: string; name: string };
  offer: { id: string; name: string | null; capacityState: string };
  recommendation: { id: string; outcome: string; offerId: string | null; createdAt: string } | null;
  hypothesis: {
    id: string;
    category: string;
    status: string | null;
    stale: boolean;
    supportingIds: readonly string[];
    contradictingIds: readonly string[];
  } | null;
  /** The freshest approved, current signal on the account. */
  signal: { id: string; typeKey: string; observedAt: string } | null;
}

export type RationaleRefusal = "no_person_reason" | "offer_not_recommended" | "no_reason_now";

export type RationaleResult =
  | { ok: true; rationale: Rationale; usesUncertainHypothesis: boolean; ruleVersion: string }
  | { ok: false; code: RationaleRefusal };

const label = (key: string) => key.replace(/_/g, " ");

export function buildRationale(f: RationaleFacts): RationaleResult {
  if (!f.contact.buyerRole || f.contact.buyerRole === "unknown")
    return { ok: false, code: "no_person_reason" };
  if (
    !f.recommendation ||
    f.recommendation.outcome !== "offer" ||
    f.recommendation.offerId !== f.offer.id
  ) {
    return { ok: false, code: "offer_not_recommended" };
  }
  const hyp =
    f.hypothesis && !f.hypothesis.stale && f.hypothesis.status !== "rejected" ? f.hypothesis : null;
  if (!hyp && !f.signal) return { ok: false, code: "no_reason_now" };
  const uncertain = hyp !== null && hyp.status !== "validated";
  const offerName = f.offer.name ?? f.offer.id;

  const nowParts: string[] = [];
  if (hyp) {
    nowParts.push(
      `The ${label(hyp.category)} hypothesis for ${f.account.name} is ${hyp.status ?? "unrated"}${uncertain ? " (uncertain: not validated)" : ""}.`,
    );
  }
  if (f.signal) {
    nowParts.push(
      `The latest approved signal (${label(f.signal.typeKey)}) was observed on ${f.signal.observedAt.slice(0, 10)}.`,
    );
  }
  const contradicting = hyp ? [...hyp.contradictingIds] : [];
  const changes = [
    "the contact unsubscribes or refuses contact",
    "the hypothesis is rejected or goes stale",
    ...(contradicting.length
      ? [`the contradicting evidence (${contradicting.join(", ")}) is confirmed`]
      : []),
    `the capacity of ${offerName} runs out`,
    "the routing recommendation names another offer",
  ];
  return {
    ok: true,
    usesUncertainHypothesis: uncertain,
    ruleVersion: RATIONALE_RULE_VERSION,
    rationale: {
      person: {
        text: `Their recorded buyer role at ${f.account.name} is ${f.contact.roleLabel ?? label(f.contact.buyerRole)}.`,
        evidenceRefs: [f.contact.id],
        contradictingRefs: [],
      },
      offer: {
        text: `The routing recommendation of ${f.recommendation.createdAt.slice(0, 10)} names ${offerName}; its capacity is ${label(f.offer.capacityState)}.`,
        evidenceRefs: [f.recommendation.id],
        contradictingRefs: [],
      },
      now: {
        text: nowParts.join(" "),
        evidenceRefs: [
          ...(hyp ? [hyp.id, ...hyp.supportingIds] : []),
          ...(f.signal ? [f.signal.id] : []),
        ],
        contradictingRefs: contradicting,
      },
      wouldChange: {
        text: `This recipient would be removed or the offer would change if ${changes.join("; or if ")}.`,
        evidenceRefs: [f.contact.id, ...(hyp ? [hyp.id] : []), f.recommendation.id],
        contradictingRefs: contradicting,
      },
    },
  };
}
