import type { BuyingStage, ConfidenceBand, NbaAction, Ref } from "./actions.js";
import type { AllowedResult } from "./allowed.js";
import type { IntentState } from "./state.js";
import type { Target } from "./targets.js";

// Template explanations (spec FR-014, FR-017, constitution XII): why this, why now, why this person and
// what would change it, written from codes and counts only. Used when the assistant is off or its output
// is refused, and for the rationale. No claim, price or name appears in a template.

export const ACTION_LABELS: Readonly<Record<NbaAction, string>> = {
  do_nothing: "Do nothing for now",
  research_account: "Research the account",
  verify_icp: "Verify the ICP fit",
  enrich_stakeholder: "Identify a missing stakeholder",
  request_artifact: "Request a non-PHI artifact",
  invite_offer_1: "Invite to Offer 1",
  invite_offer_6: "Invite to Offer 6",
  offer_offer_5: "Offer Offer 5",
  schedule_call: "Schedule a discovery or scoping call",
  request_qualification_info: "Request missing qualification information",
  prepare_brief: "Prepare a technical brief",
  prepare_paid_scope: "Prepare a paid scope",
  alert_service_lead: "Alert the service lead",
  suppress_contact: "Suppress the contact",
  disqualify_or_defer: "Disqualify or defer the account",
};

const WHY_THIS: Readonly<Record<NbaAction, string>> = {
  do_nothing:
    "Nothing else is allowed or useful yet; doing nothing is a recorded, deliberate outcome.",
  research_account:
    "The evidence is not yet strong enough to act on, so more research comes first.",
  verify_icp: "The ICP fit is not established, so it is checked before anything else.",
  enrich_stakeholder: "A key stakeholder is not yet identified.",
  request_artifact: "A non-PHI artifact would test the suspected problem.",
  invite_offer_1: "The account fits ICP 1 and routing lists Offer 1 with room.",
  invite_offer_6: "The account fits ICP 2 and routing lists Offer 6 with room.",
  offer_offer_5: "Routing lists Offer 5 for the account.",
  schedule_call: "A qualification or held workshop needs a discovery or scoping call.",
  request_qualification_info: "The qualification is missing information.",
  prepare_brief: "A qualification or held workshop is ready for a technical brief.",
  prepare_paid_scope: "The qualification meets its SQL rule.",
  alert_service_lead: "The SQL rule is met or a scope request is open.",
  suppress_contact: "A contact asked to opt out and the opt-out is not yet applied.",
  disqualify_or_defer: "The account does not warrant further work now.",
};

export interface TemplateWhy {
  this: string;
  now: string;
  person: string;
  wouldChange: string;
}

const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`;

export function templateWhy(input: {
  action: NbaAction;
  target: Target;
  band: ConfidenceBand;
  stage: BuyingStage;
  result: AllowedResult;
  state: IntentState;
}): TemplateWhy {
  const { action, target, band, stage, result } = input;
  const now = `Confidence is ${band} and the buying stage is ${stage.replace(/_/g, " ")}; ${result.allowed.length} of 15 actions are allowed (rules ${result.rulesVersion}).`;
  const person =
    target.kind === "contact"
      ? "It addresses the account's reachable contact with a known buyer role first."
      : target.kind === "stakeholder_role"
        ? `The ${target.id.replace(/_/g, " ")} is not yet identified.`
        : "It concerns the account as a whole; no individual is contacted.";
  const changes: string[] = [];
  if (band === "low") {
    changes.push(
      "Buyer-confirmed pain, or a supported hypothesis with a current approved signal, would raise confidence.",
    );
  }
  const full = result.removed.filter((r) => r.rule === "offer_full");
  if (full.length > 0) changes.push("Room opening in a full offer would allow inviting to it.");
  if (result.removed.some((r) => r.rule === "sql_not_met")) {
    changes.push("Meeting the SQL rule would allow a paid scope.");
  }
  if (changes.length === 0)
    changes.push(
      "A change in fit, evidence, qualification, capacity or suppression would re-evaluate it.",
    );
  return {
    this: clip(WHY_THIS[action], 300),
    now: clip(now, 300),
    person: clip(person, 300),
    wouldChange: clip(changes.join(" "), 300),
  };
}

/** The action's evidence references: the supporting records the state lists, at most ten. */
export function supportingRefs(action: NbaAction, state: IntentState): Ref[] {
  const offer = state.offers.find((o) => o.action === action);
  const refs: Ref[] = [
    ...(offer?.offerId ? [{ kind: "offer" as const, id: offer.offerId }] : []),
    ...state.problem.buyerConfirmed,
    ...state.problem.supportedHypotheses,
    ...state.problem.currentApprovedSignals,
    ...state.qualification.refs,
    ...state.workshops.refs,
    ...state.icp.refs,
    ...state.engagement.refs,
  ];
  const seen = new Set<string>();
  const unique = refs.filter((r) => {
    const k = `${r.kind}:${r.id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return unique.length > 0 ? unique.slice(0, 10) : [{ kind: "account", id: state.accountId }];
}

/** A short rationale for the assessment (FR-008), from codes only. */
export function templateRationale(input: {
  band: ConfidenceBand;
  bandReasons: string[];
  stage: BuyingStage;
  state: IntentState;
}): string {
  const s = input.state;
  const parts = [
    `Fit ${s.icp.onHold ? "on hold" : s.icp.fit}${s.icp.key ? ` (${s.icp.key})` : ""}.`,
    `${s.problem.buyerConfirmed.length} buyer-confirmed, ${s.problem.supportedHypotheses.length} supported hypotheses, ${s.problem.currentApprovedSignals.length} current approved signals, ${s.contradictions.length} contradictions.`,
    `Confidence ${input.band} (${input.bandReasons.join(", ") || "none"}); stage ${input.stage.replace(/_/g, " ")}.`,
  ];
  return clip(parts.join(" "), 600);
}
