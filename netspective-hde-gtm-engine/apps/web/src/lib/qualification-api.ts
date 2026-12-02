import { call, newKey } from "./catalogue-http.js";

// Browser-side client for qualification and paid scope (contracts/qualification.openapi.yaml, feature 008).
// Nothing here sends a message, quotes a price, staffing, a service level or a warranty, or stores an amount.

export type FactStatus = "confirmed" | "hypothesised" | "unknown" | "none";
export type Source = "workshop" | "call" | "email";
export type OutcomeKind = "qualified" | "not_qualified" | "defer";
export type FactValue =
  | { name: string; role: string; contactId?: string; inferredRole?: string }
  | { text: string }
  | { category: string }
  | { problemStatementId: string };

export interface Evidence {
  id: string;
  kind: "record" | "note";
  evidenceRefId: string | null;
  note: string | null;
  source: Source | null;
  statedByLabel: string | null;
  occurredOn: string | null;
  buyerStatement: boolean;
  flagged: boolean;
  recordedAt: string;
}
export interface FactVersion {
  versionNo: number;
  status: FactStatus;
  value?: FactValue;
  source: string | null;
  occurredOn: string | null;
  basis: string | null;
  changeReason: string | null;
  viaAssessmentId: string | null;
  evidenceIds: string[];
  recordedBy: string;
  recordedAt: string;
}
export interface Fact {
  id: string;
  dimension: string;
  status: FactStatus;
  value?: FactValue;
  source: string | null;
  occurredOn: string | null;
  basis: string | null;
  lockNo: number;
  needsReview: boolean;
  suppressedPerson?: boolean;
  evidence: Evidence[];
  history: FactVersion[];
}
export interface Condition {
  key: string;
  met: boolean;
  why: "met" | "missing" | "unconfirmed" | "not_from_buyer" | "not_in_session" | "none_recorded";
  wouldMeet: string | null;
}
export interface Evaluation {
  id: string;
  ruleVersionNo: number;
  sqlMet: boolean;
  never: boolean;
  neverReason: string | null;
  conditions: Condition[];
  evaluatedAt: string;
}
export interface Outcome {
  id: string;
  outcome: OutcomeKind;
  reasonKey: string | null;
  notes: string | null;
  revisitOn: string | null;
  changeReason: string | null;
  sqlMet: boolean;
  recordedBy: string;
  recordedAt: string;
}
export interface QualificationSummary {
  id: string;
  workshopId: string;
  accountId: string;
  accountName?: string;
  offerId: string;
  offerKey: string;
  sqlMet: boolean;
  never: boolean;
  outcome: OutcomeKind | null;
  createdAt: string;
}
export interface Qualification extends QualificationSummary {
  contactId: string;
  facts: Fact[];
  /** Every piece of evidence on this qualification, linked to a fact or not. */
  evidence: Evidence[];
  fundingPath: {
    status: FactStatus;
    category: string | null;
    budgetOwner: Fact;
    signalContext: { signalId: string; summary: string }[];
  };
  problemStatements: { id: string; revisionNo: number; statement: string; recordedAt: string }[];
  evaluation: Evaluation;
  outcomes: Outcome[];
  earlierQualificationIds: string[];
  notices: string[];
  suggestedScope?: { useCase: string; sources: string[] };
}
export interface Assessment {
  id: string;
  qualificationId: string;
  verdict: OutcomeKind;
  confidence: "low" | "medium" | "high";
  rationale: string;
  reviewStatus: "unreviewed" | "accepted" | "dismissed";
  ruleConflict: boolean;
  injectionFlagged: boolean;
  outOfDate: boolean;
  items: {
    dimension: string;
    status: "hypothesised" | "unknown";
    value?: FactValue;
    basis?: string;
    noteQuotes: string[];
    evidenceIds: string[];
    contradictoryEvidenceIds: string[];
  }[];
  confirmedFactIds: string[];
  inferences: {
    statement: string;
    evidenceIds: string[];
    contradictoryEvidenceIds: string[];
    basis: string;
  }[];
  unknowns: string[];
  dropped: number;
  createdAt: string;
}
export interface DueItem {
  workshopId: string;
  accountId: string;
  accountName?: string;
  qualificationId: string | null;
  sessionDate: string;
  dueOn: string;
  overdueBusinessDays: number;
  approaching: boolean;
}
export interface ScopeContent {
  formats: string[];
  sources: string[];
  senders: string[];
  useCase: string;
  environment: string;
}
export interface ScopeRequest {
  id: string;
  qualificationId: string;
  engagementTypeKey: "sender_readiness_sprint" | "input_audit";
  state: "requested" | "withdrawn";
  supported: boolean;
  notice: "no_longer_supported" | null;
  currentRevisionNo: number;
  lockNo: number;
  withdrawReason: string | null;
  revisions: (ScopeContent & {
    revisionNo: number;
    changeReason: string | null;
    editedAt: string;
  })[];
  createdAt: string;
}
export interface SqlAnswer {
  offerId: string;
  never: boolean;
  reason: string;
}

export interface FactBody {
  status: "hypothesised" | "unknown" | "none";
  value?: FactValue;
  basis?: string;
  source?: Source;
  occurredOn?: string;
  evidenceIds?: string[];
  changeReason?: string;
  lockNo: number;
}
export interface ConfirmBody {
  source?: Source;
  occurredOn?: string;
  evidenceIds?: string[];
  value?: FactValue;
  changeReason?: string;
  lockNo: number;
}
export interface EvidenceBody {
  kind: "record" | "note";
  evidenceRefId?: string;
  note?: string;
  source?: Source;
  statedByLabel?: string;
  buyerSide?: boolean;
  occurredOn?: string;
}
export interface OutcomeBody {
  outcome: OutcomeKind;
  reasonKey?: string;
  notes?: string;
  revisitOn?: string;
  changeReason?: string;
}

export interface QualificationApi {
  list(filter: { offerId?: string; sqlMet?: string; outcome?: string }): Promise<{
    items: QualificationSummary[];
  }>;
  due(): Promise<{ items: DueItem[]; targetBusinessDays: number; approachingDays?: number }>;
  open(workshopId: string): Promise<Qualification>;
  get(id: string): Promise<Qualification>;
  addProblemStatement(id: string, statement: string): Promise<unknown>;
  addEvidence(id: string, body: EvidenceBody): Promise<Evidence>;
  flagEvidence(evidenceId: string, reason: string): Promise<Evidence>;
  recordFact(factId: string, body: FactBody): Promise<Fact>;
  confirmFact(factId: string, body: ConfirmBody): Promise<Fact>;
  recordOutcome(id: string, body: OutcomeBody): Promise<Outcome>;
  recordScopingCall(
    id: string,
    body: { calledOn: string; attendees: string; note?: string },
  ): Promise<unknown>;
  requestAssessment(id: string, notes?: string): Promise<Assessment>;
  assessments(id: string): Promise<{ items: Assessment[] }>;
  acceptAssessment(assessmentId: string, dimensions: string[]): Promise<Qualification>;
  dismissAssessment(assessmentId: string): Promise<Assessment>;
  scopeRequests(qualificationId: string): Promise<{ items: ScopeRequest[] }>;
  createScopeRequest(
    body: ScopeContent & { qualificationId: string; engagementTypeKey: string },
  ): Promise<ScopeRequest>;
  reviseScopeRequest(
    id: string,
    body: ScopeContent & { changeReason: string; lockNo: number },
  ): Promise<ScopeRequest>;
  withdrawScopeRequest(id: string, body: { reason: string; lockNo: number }): Promise<ScopeRequest>;
  sqlAnswer(offerId: string): Promise<SqlAnswer>;
}

const enc = encodeURIComponent;
const post = <T>(path: string, body?: unknown) => call<T>("POST", path, newKey(), body ?? {});

export const browserQualificationApi: QualificationApi = {
  list: (filter) => {
    const query = new URLSearchParams(
      Object.entries(filter).filter((e): e is [string, string] => Boolean(e[1])),
    ).toString();
    return call("GET", `/qualifications${query ? `?${query}` : ""}`);
  },
  due: () => call("GET", "/scoping-calls/due"),
  open: (workshopId) => post("/qualifications", { workshopId }),
  get: (id) => call("GET", `/qualifications/${enc(id)}`),
  addProblemStatement: (id, statement) =>
    post(`/qualifications/${enc(id)}/problem-statements`, { statement }),
  addEvidence: (id, body) => post(`/qualifications/${enc(id)}/evidence`, body),
  flagEvidence: (evidenceId, reason) =>
    post(`/qualification-evidence/${enc(evidenceId)}/flags`, { reason }),
  recordFact: (factId, body) => call("PUT", `/qualification-facts/${enc(factId)}`, newKey(), body),
  confirmFact: (factId, body) =>
    call("PATCH", `/qualification-facts/${enc(factId)}/confirm`, newKey(), body),
  recordOutcome: (id, body) => post(`/qualifications/${enc(id)}/outcomes`, body),
  recordScopingCall: (id, body) => post(`/qualifications/${enc(id)}/scoping-calls`, body),
  requestAssessment: (id, notes) =>
    post("/qualification-assessments", { qualificationId: id, ...(notes ? { notes } : {}) }),
  assessments: (id) => call("GET", `/qualifications/${enc(id)}/assessments`),
  acceptAssessment: (assessmentId, dimensions) =>
    post(`/qualification-assessments/${enc(assessmentId)}/accept`, { dimensions }),
  dismissAssessment: (assessmentId) =>
    post(`/qualification-assessments/${enc(assessmentId)}/dismiss`),
  scopeRequests: (qualificationId) =>
    call("GET", `/scope-requests?qualificationId=${enc(qualificationId)}`),
  createScopeRequest: (body) => post("/scope-requests", body),
  reviseScopeRequest: (id, body) => post(`/scope-requests/${enc(id)}/revisions`, body),
  withdrawScopeRequest: (id, body) => post(`/scope-requests/${enc(id)}/withdraw`, body),
  sqlAnswer: (offerId) => call("GET", `/sql-answer?offerId=${enc(offerId)}`),
};

export const DIMENSION_TEXT: Record<string, string> = {
  problem: "Problem",
  impact: "Impact",
  owner: "Owner",
  champion: "Champion",
  economic_buyer: "Economic buyer",
  urgency: "Urgency",
  funding_path: "Funding path",
  scope: "Scope",
  evidence_available: "Evidence available",
  next_step: "Next step",
  budget_owner: "Data or AI budget owner",
};
export const PERSON_DIMENSIONS = ["owner", "champion", "economic_buyer", "budget_owner"];
export const STATUS_TEXT: Record<FactStatus, string> = {
  confirmed: "Confirmed",
  hypothesised: "Hypothesised",
  unknown: "Unknown",
  none: "None",
};
export const CONDITION_TEXT: Record<string, string> = {
  economic_buyer_named_confirmed: "A named economic buyer, confirmed by the buyer organisation",
  funding_confirmed_in_session:
    "A funding path confirmed in the workshop or a later call with the buyer",
  pilot_owner_named_confirmed: "A named pilot owner, confirmed by the buyer organisation",
  budget_owner_named_confirmed: "An identified data or AI budget owner, named and confirmed",
};
export const WHY_TEXT: Record<Condition["why"], string> = {
  met: "Met",
  missing: "Missing: nothing is recorded yet",
  unconfirmed: "Only a hypothesis so far",
  not_from_buyer: "Not yet backed by a statement from the buyer organisation",
  not_in_session: "Not confirmed in the workshop or a call with the buyer",
  none_recorded: "Recorded as none",
};
export const REASON_TEXT: Record<string, string> = {
  pain_not_material: "Pain not material",
  no_clear_owner: "No clear owner",
  no_funding_path: "No funding path",
  timing_not_established: "Timing not established",
  procurement_friction: "Procurement friction",
  existing_solution_adequate: "Existing solution adequate",
  outside_icp: "Outside ICP",
  delivery_capability_mismatch: "Delivery capability mismatch",
  no_response: "No response",
  other: "Other",
};
export const OUTCOME_TEXT: Record<OutcomeKind, string> = {
  qualified: "Qualified",
  not_qualified: "Not qualified",
  defer: "Defer",
};
export const FUNDING_TEXT: Record<string, string> = {
  state_program_funds: "State program funds",
  data_ai_budget: "Data or AI budget",
  grant: "Grant",
  operating_budget: "Operating budget",
  other: "Other",
};
export const NOTICE_TEXT: Record<string, string> = {
  account_suppressed: "This account is suppressed. Do not contact them.",
  contact_suppressed: "This contact is suppressed. Do not contact them.",
  consent_withdrawn: "Consent to be contacted has been withdrawn.",
  fact_needs_review: "Some evidence was flagged or contradicted. Review the facts marked.",
  rule_version_changed: "The rules changed since the first evaluation. The latest version applies.",
};
export const ENGAGEMENT_TEXT: Record<string, string> = {
  sender_readiness_sprint: "Sender Readiness Sprint",
  input_audit: "Input Audit",
};
export const OFFER_NAME: Record<string, string> = {
  "offer-1": "Offer 1, Sender Onboarding Friction Map",
  "offer-6": "Offer 6, Pilot Input Trace Workshop",
};

export function describeValue(value: FactValue | undefined): string {
  if (!value) return "";
  if ("name" in value) {
    const guess = value.inferredRole ? ` (inferred role, a guess: ${value.inferredRole})` : "";
    return `${value.name}, ${value.role}${guess}`;
  }
  if ("text" in value) return value.text;
  if ("category" in value) return FUNDING_TEXT[value.category] ?? value.category;
  return "A recorded problem statement";
}
