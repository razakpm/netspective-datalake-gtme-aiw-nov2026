import { OFFER_1, OFFER_5, OFFER_6 } from "../routing/types.js";

// Feature 011 typed values (data-model.md "Typed values", research R-05, R-07). Pure data. The approval
// requirement and owner role per action are hypotheses (open question #60).

export const NBA_ACTIONS = [
  "do_nothing",
  "research_account",
  "verify_icp",
  "enrich_stakeholder",
  "request_artifact",
  "invite_offer_1",
  "invite_offer_6",
  "offer_offer_5",
  "schedule_call",
  "request_qualification_info",
  "prepare_brief",
  "prepare_paid_scope",
  "alert_service_lead",
  "suppress_contact",
  "disqualify_or_defer",
] as const;
export type NbaAction = (typeof NBA_ACTIONS)[number];

export const INTENT_BANDS = ["low", "medium", "high"] as const;
export type ConfidenceBand = (typeof INTENT_BANDS)[number];

export const BUYING_STAGES = [
  "not_a_target",
  "no_signal",
  "problem_suspected",
  "problem_confirmed",
  "engaged",
  "qualifying",
  "scoping",
  "deferred",
] as const;
export type BuyingStage = (typeof BUYING_STAGES)[number];

export const URGENCIES = ["low", "normal", "high"] as const;
export type Urgency = (typeof URGENCIES)[number];

export const TARGET_KINDS = ["account", "contact", "stakeholder_role"] as const;
export type TargetKind = (typeof TARGET_KINDS)[number];

export const APPROVALS = ["none", "decide", "approve"] as const;
export type Approval = (typeof APPROVALS)[number];

export const OWNER_ROLES = ["gtm_operator", "sales_service_lead"] as const;
export type OwnerRole = (typeof OWNER_ROLES)[number];

export const NBA_STATES = [
  "open",
  "snoozed",
  "accepted",
  "rejected",
  "superseded",
  "expired",
] as const;
export type NbaState = (typeof NBA_STATES)[number];

export const NBA_DECISIONS = ["accept", "reject", "snooze"] as const;
export type NbaDecision = (typeof NBA_DECISIONS)[number];

export const REJECT_REASONS = [
  "wrong_timing",
  "wrong_person",
  "evidence_wrong",
  "already_in_hand",
  "not_a_fit",
  "other",
] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

export const SUPERSEDE_REASONS = [
  "capacity",
  "suppression",
  "icp",
  "confidence",
  "qualification",
  "inputs_changed",
  "snooze_ended",
] as const;
export type SupersedeReason = (typeof SUPERSEDE_REASONS)[number];

export const ASSESSMENT_TRIGGERS = ["event", "nightly", "request", "go_live"] as const;
export type AssessmentTrigger = (typeof ASSESSMENT_TRIGGERS)[number];

/** The 18 dimensions of FR-001, in display order. */
export const INTENT_DIMENSIONS = [
  "icp_fit",
  "problem_category",
  "external_evidence",
  "first_party_engagement",
  "buyer_confirmed_pain",
  "owner",
  "champion",
  "economic_buyer",
  "urgency",
  "funding",
  "capability",
  "offer_fit",
  "delivery_capacity",
  "supporting_evidence",
  "contradictory_evidence",
  "buying_stage",
  "confidence",
  "rationale",
] as const;
export type IntentDimension = (typeof INTENT_DIMENSIONS)[number];

/** Evidence status (constitution II) plus `unknown` for a dimension with no record. */
export const DIMENSION_STATUSES = [
  "buyer_confirmed",
  "observed",
  "derived_interpretation",
  "ai_hypothesis",
  "unverified_assumption",
  "contradictory",
  "unknown",
] as const;
export type DimensionStatus = (typeof DIMENSION_STATUSES)[number];

export const REF_KINDS = [
  // The account record itself: the evidence for "research account" when nothing else is recorded.
  "account",
  "signal",
  "hypothesis",
  "icp_assessment",
  "qualification_fact",
  "evaluation",
  "workshop",
  "engagement_event",
  "offer",
  "capacity",
  "recommendation",
  "suppression",
  "extract",
] as const;
export type RefKind = (typeof REF_KINDS)[number];
export interface Ref {
  kind: RefKind;
  id: string;
}

export type ActionGroup =
  | "research"
  | "outreach"
  | "offer"
  | "call"
  | "brief"
  | "scope"
  | "alert"
  | "contact_hygiene"
  | "disposition";

export interface ActionSpec {
  action: NbaAction;
  group: ActionGroup;
  /** Needs a contact that may be contacted (the contact actions of research R-05). */
  contactsTarget: boolean;
  targetKind: TargetKind;
  approval: Approval;
  ownerRole: OwnerRole;
  /** Offer key from the catalogue, for the three offer actions. */
  offerKey: string | null;
}

const spec = (
  action: NbaAction,
  group: ActionGroup,
  targetKind: TargetKind,
  approval: Approval,
  ownerRole: OwnerRole,
  extra: { contactsTarget?: boolean; offerKey?: string } = {},
): ActionSpec => ({
  action,
  group,
  targetKind,
  approval,
  ownerRole,
  contactsTarget: extra.contactsTarget ?? false,
  offerKey: extra.offerKey ?? null,
});

const OP = "gtm_operator";
const LEAD = "sales_service_lead";

export const ACTION_SPECS: Readonly<Record<NbaAction, ActionSpec>> = {
  do_nothing: spec("do_nothing", "research", "account", "none", OP),
  research_account: spec("research_account", "research", "account", "none", OP),
  verify_icp: spec("verify_icp", "research", "account", "none", OP),
  enrich_stakeholder: spec("enrich_stakeholder", "research", "stakeholder_role", "none", OP),
  request_artifact: spec("request_artifact", "outreach", "contact", "decide", OP, {
    contactsTarget: true,
  }),
  invite_offer_1: spec("invite_offer_1", "offer", "contact", "decide", OP, {
    contactsTarget: true,
    offerKey: OFFER_1,
  }),
  invite_offer_6: spec("invite_offer_6", "offer", "contact", "decide", OP, {
    contactsTarget: true,
    offerKey: OFFER_6,
  }),
  offer_offer_5: spec("offer_offer_5", "offer", "contact", "decide", OP, {
    contactsTarget: true,
    offerKey: OFFER_5,
  }),
  schedule_call: spec("schedule_call", "call", "contact", "decide", OP, { contactsTarget: true }),
  request_qualification_info: spec(
    "request_qualification_info",
    "outreach",
    "contact",
    "decide",
    OP,
    {
      contactsTarget: true,
    },
  ),
  prepare_brief: spec("prepare_brief", "brief", "account", "decide", LEAD),
  prepare_paid_scope: spec("prepare_paid_scope", "scope", "account", "approve", LEAD),
  alert_service_lead: spec("alert_service_lead", "alert", "account", "approve", LEAD),
  suppress_contact: spec("suppress_contact", "contact_hygiene", "contact", "decide", OP),
  disqualify_or_defer: spec("disqualify_or_defer", "disposition", "account", "approve", LEAD),
};

/** The actions low confidence or an unknown fit still allows (FR-011, US3). */
export const LOW_CONFIDENCE_ACTIONS: readonly NbaAction[] = [
  "research_account",
  "verify_icp",
  "enrich_stakeholder",
  "do_nothing",
];

/** Alias used by the gate tests and the queue (US3). */
export const INTENT_CONFIDENCE_GATE = LOW_CONFIDENCE_ACTIONS;

/** What an excluded or on-hold fit still allows (FR-011; research R-05 departure: no research either). */
export const EXCLUDED_FIT_ACTIONS: readonly NbaAction[] = [
  "do_nothing",
  "disqualify_or_defer",
  "suppress_contact",
];

export const CONTACT_ACTIONS: readonly NbaAction[] = NBA_ACTIONS.filter(
  (a) => ACTION_SPECS[a].contactsTarget,
);
export const OFFER_ACTIONS: readonly NbaAction[] = NBA_ACTIONS.filter(
  (a) => ACTION_SPECS[a].offerKey !== null,
);
