import { call, newKey } from "./catalogue-http.js";

// Browser-side client for intent assessments and next best actions (contracts/intent.openapi.yaml, feature 011).
// Accepting an action records who will take the step; nothing is sent or changed elsewhere.

export type ActionCode =
  | "do_nothing"
  | "research_account"
  | "verify_icp"
  | "enrich_stakeholder"
  | "request_artifact"
  | "invite_offer_1"
  | "invite_offer_6"
  | "offer_offer_5"
  | "schedule_call"
  | "request_qualification_info"
  | "prepare_brief"
  | "prepare_paid_scope"
  | "alert_service_lead"
  | "suppress_contact"
  | "disqualify_or_defer";

export const ACTION_LABEL: Record<ActionCode, string> = {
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

export const REJECT_REASON_LABEL = {
  wrong_timing: "Wrong timing",
  wrong_person: "Wrong person",
  evidence_wrong: "Evidence is wrong",
  already_in_hand: "Already in hand",
  not_a_fit: "Not a fit",
  other: "Other",
} as const;
export type RejectReason = keyof typeof REJECT_REASON_LABEL;

export interface Ref {
  kind: string;
  id: string;
}
export interface Dimension {
  value: string | null;
  status: string;
  refs: Ref[];
}
export interface Assessment {
  id: string;
  accountId: string;
  versionNo: number;
  dimensions: Record<string, Dimension>;
  confidence: "low" | "medium" | "high";
  buyingStage: string;
  score: number;
  rationale: string;
  rulesVersion: string;
  trigger?: string;
  createdAt: string;
}
export interface ActionSummary {
  id: string;
  accountId: string;
  accountName: string | null;
  action: ActionCode;
  target: { kind: "account" | "contact" | "stakeholder_role"; id: string };
  urgency: "low" | "normal" | "high";
  confidence: "low" | "medium" | "high";
  ownerRole: string;
  approval: "none" | "decide" | "approve";
  reviewAt: string;
  state: "open" | "snoozed" | "accepted" | "rejected" | "superseded" | "expired";
  assisted: boolean;
  noLongerAllowed: string | null;
  score: number;
}
export interface Decision {
  decision: "accept" | "reject" | "snooze";
  reasonCode: string | null;
  notes: string | null;
  ownerUserId: string | null;
  dueOn: string | null;
  snoozedUntil: string | null;
  decidedBy: string;
  decidedAt: string;
}
export interface Action extends ActionSummary {
  assessmentId: string;
  reason: string;
  why: { this: string; now: string; person: string; wouldChange: string };
  evidenceRefs: Ref[];
  contradictingRefs: Ref[];
  alternatives: { action: ActionCode; reason: string }[];
  removed: { action: ActionCode; rule: string; facts?: string[] }[];
  fallbackReason: string | null;
  model: string | null;
  promptVersion: string | null;
  snoozedUntil: string | null;
  supersededBy: string | null;
  supersededReason: string | null;
  inputsChangedAt: string | null;
  earlierRejection?: { reasonCode: string; decidedAt: string } | null;
  decisions: Decision[];
  rulesVersion: string;
  createdAt: string;
}
export interface AccountIntent {
  accountId: string;
  assessment: Assessment | null;
  action: Action | null;
  lastDecided?: Action | null;
}
export interface QueueFilter {
  state?: string;
  action?: string;
  urgency?: string;
  confidence?: string;
  ownerRole?: string;
  dueBefore?: string;
  flagged?: string;
  sort?: string;
}
export type DecisionBody =
  | { decision: "accept"; ownerUserId?: string; dueOn?: string }
  | { decision: "reject"; reasonCode: RejectReason; notes?: string }
  | { decision: "snooze"; snoozedUntil: string };

export interface IntentApi {
  accountIntent(accountId: string): Promise<AccountIntent>;
  history(accountId: string): Promise<{ assessments: Assessment[]; actions: Action[] }>;
  evaluate(accountId: string): Promise<AccountIntent>;
  evaluateAll(all?: boolean): Promise<{ queued: number }>;
  queue(filter: QueueFilter): Promise<{ items: ActionSummary[] }>;
  action(id: string): Promise<Action>;
  decide(id: string, body: DecisionBody): Promise<Action>;
}

const enc = encodeURIComponent;
const query = (f: Record<string, string | undefined>) => {
  const q = new URLSearchParams(
    Object.entries(f).filter((e): e is [string, string] => Boolean(e[1])),
  ).toString();
  return q ? `?${q}` : "";
};

export const browserIntentApi: IntentApi = {
  accountIntent: (id) => call("GET", `/accounts/${enc(id)}/intent`),
  history: (id) => call("GET", `/accounts/${enc(id)}/intent/history`),
  evaluate: (id) => call("POST", `/accounts/${enc(id)}/intent/evaluations`, newKey(), {}),
  evaluateAll: (all) => call("POST", "/intent/evaluations", newKey(), all ? { all: true } : {}),
  queue: (f) => call("GET", `/next-best-actions${query(f as Record<string, string | undefined>)}`),
  action: (id) => call("GET", `/next-best-actions/${enc(id)}`),
  decide: (id, body) => call("POST", `/next-best-actions/${enc(id)}/decisions`, newKey(), body),
};
