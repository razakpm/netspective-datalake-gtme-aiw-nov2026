import { call, newKey } from "./catalogue-http.js";

// Browser-side client for the pipeline, experiments, analytics, reports and CRM pushes (feature 012,
// contracts/pipeline.openapi.yaml). No deal value, forecast or probability exists: the only amount is a
// buyer-confirmed value, returned only to people who may see it. Nothing here sends anything to a buyer.

export const STAGES = [
  "target_identified",
  "researched",
  "icp_matched",
  "hypothesis_formed",
  "engaged",
  "offer_requested",
  "session_booked",
  "session_held",
  "problem_validated",
  "qualified",
  "scoping",
  "proposal",
  "won",
  "lost",
  "deferred",
  "disqualified",
] as const;
export type Stage = (typeof STAGES)[number];
export const CLOSING: readonly Stage[] = ["won", "lost", "deferred", "disqualified"];
export const STAGE_LABEL = (s: string) => s.replace(/_/g, " ");

export const REASONS_BY_RESULT: Record<string, readonly string[]> = {
  won: ["scope_agreed", "other"],
  lost: [
    "no_budget",
    "no_economic_buyer",
    "chose_competitor",
    "chose_internal",
    "no_decision",
    "timing",
    "scope_mismatch",
    "other",
  ],
  deferred: [
    "no_economic_buyer",
    "no_funding_path",
    "timing",
    "capacity",
    "waiting_on_buyer",
    "other",
  ],
  disqualified: ["icp_excluded", "no_problem", "not_reachable", "duplicate", "other"],
};
export const FORWARD_REASONS = ["progress", "buyer_confirmed", "other"] as const;
export const BACKWARD_REASONS = ["correction", "buyer_regressed", "other"] as const;

export interface Value {
  id: string;
  amountMinor: number;
  currency: string;
  evidence: { kind: string; id: string };
  note: string | null;
  recordedBy: string;
  recordedAt: string;
}
export interface Opportunity {
  id: string;
  accountId: string;
  accountName: string;
  stage: Stage;
  state: "open" | "closed";
  offerKey: string | null;
  paidTypeKey: string | null;
  ownerUserId: string | null;
  previousId: string | null;
  flags: ("icp_excluded" | "trigger_corrected")[];
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  /** Present only for callers who may see commercial values. */
  value?: Value | null;
}
export interface HistoryEntry {
  id: string;
  fromStage: Stage | null;
  toStage: Stage;
  mode: "auto" | "inferred" | "backfilled" | "manual";
  actorType: "human" | "system";
  actorId: string | null;
  reasonCode: string | null;
  notes: string | null;
  sourceEventId: string | null;
  occurredAt: string;
}
export interface QualificationEvent {
  id: string;
  item: string;
  oldStatus: string | null;
  newStatus: string;
  sourceKind: string;
  sourceId: string;
  occurredAt: string;
}
export interface Outcome {
  id: string;
  opportunityId: string;
  result: "won" | "lost" | "deferred" | "disqualified";
  reasonCode: string;
  notes: string | null;
  offerKey: string | null;
  paidTypeKey: string | null;
  hypotheses: { hypothesisId: string; verdict: "validated" | "rejected" }[];
  revisitOn: string | null;
  correctsId: string | null;
  correctionReason: string | null;
  recordedBy: string;
  recordedAt: string;
}
export interface Feedback {
  id: string;
  subjectKind: string;
  subjectId: string;
  source: string;
  summary: string;
  evidenceStatus: "buyer_confirmed" | "observed";
  recordedBy: string;
  recordedAt: string;
}
export interface OpportunityDetail extends Opportunity {
  history: HistoryEntry[];
  qualificationEvents: QualificationEvent[];
  outcomes: Outcome[];
  feedback: Feedback[];
}
export interface MoveBody {
  to: Stage;
  reasonCode: string;
  notes?: string | null;
  outcome?: {
    offerKey?: string | null;
    paidTypeKey?: string | null;
    hypotheses?: { hypothesisId: string; verdict: "validated" | "rejected" }[];
    revisitOn?: string | null;
    notes?: string | null;
  } | null;
}
export interface OpportunityFilter {
  state?: string;
  stage?: string;
  offerKey?: string;
  icp?: string;
  accountId?: string;
  flag?: string;
}

export interface Criterion {
  key: string;
  threshold: number;
  status: "hypothesis" | "measured" | "replaced";
}
export interface Experiment {
  id: string;
  key: string;
  name: string;
  hypothesis: string;
  design: {
    phases: { key: string; fromDay: number; toDay: number; label: string }[];
    contactTarget: { min: number; max: number; status: string };
    sessionTarget: { min: number; max: number; status: string };
    interviewScript: { text: string; status: string };
    windowDays: number;
  };
  passBar: Criterion[];
  startedOn: string | null;
  endsOn: string | null;
  state: "draft" | "running" | "awaiting_decision" | "decided";
  versionNo: number;
}
export interface CriterionResult {
  key: string;
  threshold: number;
  count: number;
  state: "met" | "not_met" | "incomplete";
  missing?: string[];
  recordIds: string[];
}
export interface Evaluation {
  contactAttempts: number;
  contactTarget?: { min: number; max: number };
  sessionsBooked: number;
  criteria: CriterionResult[];
  computedAt: string;
}
export interface CohortMember {
  id: string;
  accountId: string;
  contactId: string | null;
  contactable: boolean;
  notContactableReason?: string | null;
  removedAt?: string | null;
}
export interface Decision {
  id: string;
  decision: "pass" | "fail" | "inconclusive" | "extend";
  rationale: string;
  fallback: string | null;
  counts: Evaluation;
  newEndsOn: string | null;
  decidedBy: string;
  decidedAt: string;
}
export interface ExperimentDetail extends Experiment {
  cohort: CohortMember[];
  observations: {
    id: string;
    kind: string;
    text: string;
    observedOn: string;
    recordedAt: string;
  }[];
  revisions: { versionNo: number; reason: string; revisedAt: string }[];
  decisions: Decision[];
  evaluation: Evaluation;
}
export interface DecisionBody {
  decision: "pass" | "fail" | "inconclusive" | "extend";
  rationale: string;
  fallback?: string | null;
  newEndsOn?: string | null;
}

export interface Target {
  kpiKey: string;
  versionNo: number;
  value: number;
  status: "hypothesis" | "measured" | "replaced";
  source: string;
  note: string | null;
  reviewedAt: string;
  earlier?: unknown[];
}
export interface Figure {
  key: string;
  label: string;
  definition: string;
  value: number | null;
  display: "value" | "no_data" | "not_applicable";
  unit?: string;
  target?: Target | null;
  recordIds?: string[];
  conversion?: Figure;
}
export interface Filters {
  from: string;
  to: string;
  icp: "all" | "icp_1" | "icp_2";
  offer: "all" | "offer_1" | "offer_5" | "offer_6";
}
export interface FunnelReport {
  filters: Filters;
  computedAt: string;
  funnels: Record<string, Figure[]>;
}
export interface KpiReport {
  filters: Filters;
  computedAt: string;
  groups: Record<string, Figure[]>;
}
export interface SavedReport {
  id: string;
  reportKey: string;
  name: string;
  question?: string;
  filters: Partial<Filters>;
  system: boolean;
  ownerUserId?: string | null;
}
export interface ReportResult {
  report: SavedReport;
  filters: Filters;
  computedAt: string;
  columns: string[];
  rows: Record<string, string | number | null>[];
}
export interface CrmPush {
  id: string;
  opportunityId: string;
  changeId: string;
  state: "pending" | "sent" | "failed";
  attempts: number;
  lastError?: string | null;
  nextAttemptAt?: string | null;
}

export interface PipelineApi {
  listOpportunities(f: OpportunityFilter): Promise<{ items: Opportunity[] }>;
  openOpportunity(body: {
    accountId: string;
    previousId?: string | null;
    reasonCode: string;
    notes?: string | null;
  }): Promise<Opportunity>;
  getOpportunity(id: string): Promise<OpportunityDetail>;
  moveOpportunityStage(id: string, body: MoveBody): Promise<OpportunityDetail>;
  correctOutcome(id: string, body: Record<string, unknown>): Promise<Outcome>;
  recordFeedback(id: string, body: Record<string, unknown>): Promise<Feedback>;
  recordOpportunityValue(
    id: string,
    body: {
      amountMinor: number;
      currency: string;
      evidence: { kind: string; id: string };
      note?: string | null;
    },
  ): Promise<Value>;
  listExperiments(): Promise<{ items: Experiment[] }>;
  createExperiment(body: Record<string, unknown>): Promise<Experiment>;
  getExperiment(id: string): Promise<ExperimentDetail>;
  startExperiment(id: string, startedOn: string): Promise<Experiment>;
  reviseExperiment(id: string, body: Record<string, unknown>): Promise<Experiment>;
  changeExperimentCohort(id: string, body: Record<string, unknown>): Promise<CohortMember[]>;
  recordExperimentObservation(id: string, body: Record<string, unknown>): Promise<unknown>;
  decideExperiment(id: string, body: DecisionBody): Promise<Decision>;
  getOfferFunnels(f: Partial<Filters>): Promise<FunnelReport>;
  getQualificationAnalytics(f: Partial<Filters>): Promise<KpiReport>;
  getKpis(f: Partial<Filters> & { group?: string }): Promise<KpiReport>;
  refreshAnalytics(): Promise<{ computedAt: string; ingested: number }>;
  listTargets(): Promise<{ items: Target[] }>;
  updateTarget(
    kpiKey: string,
    body: { value: number; status: string; source: string; note?: string | null },
  ): Promise<Target>;
  listReports(): Promise<{ items: SavedReport[] }>;
  saveReportCopy(body: {
    reportKey: string;
    name: string;
    filters: Partial<Filters>;
  }): Promise<SavedReport>;
  runReport(id: string, f: Partial<Filters>): Promise<ReportResult>;
  listCrmPushes(state?: string): Promise<{ provider: "none" | "fake"; items: CrmPush[] }>;
  retryCrmPush(id: string): Promise<CrmPush>;
}

const enc = encodeURIComponent;
const query = (f: Record<string, string | undefined>) => {
  const q = new URLSearchParams(
    Object.entries(f).filter((e): e is [string, string] => Boolean(e[1])),
  ).toString();
  return q ? `?${q}` : "";
};
const q = (f: object) => query(f as Record<string, string | undefined>);

/** The URL of a CSV export of a read, with the same filters as the screen. */
export const csvUrl = (
  path: "/analytics/offers" | "/analytics/kpis" | "/analytics/qualification" | "/opportunities",
  f: object,
): string => `/api/v1${path}${q({ ...f, format: "csv" })}`;
export const reportCsvUrl = (id: string, f: object): string =>
  `/api/v1/analytics/reports/${enc(id)}/run${q({ ...f, format: "csv" })}`;

export const browserPipelineApi: PipelineApi = {
  listOpportunities: (f) => call("GET", `/opportunities${q(f)}`),
  openOpportunity: (b) => call("POST", "/opportunities", newKey(), b),
  getOpportunity: (id) => call("GET", `/opportunities/${enc(id)}`),
  moveOpportunityStage: (id, b) => call("POST", `/opportunities/${enc(id)}/stage`, newKey(), b),
  correctOutcome: (id, b) => call("POST", `/opportunities/${enc(id)}/outcomes`, newKey(), b),
  recordFeedback: (id, b) => call("POST", `/opportunities/${enc(id)}/feedback`, newKey(), b),
  recordOpportunityValue: (id, b) => call("POST", `/opportunities/${enc(id)}/value`, newKey(), b),
  listExperiments: () => call("GET", "/experiments"),
  createExperiment: (b) => call("POST", "/experiments", newKey(), b),
  getExperiment: (id) => call("GET", `/experiments/${enc(id)}`),
  startExperiment: (id, startedOn) =>
    call("POST", `/experiments/${enc(id)}/start`, newKey(), { startedOn }),
  reviseExperiment: (id, b) => call("POST", `/experiments/${enc(id)}/revisions`, newKey(), b),
  changeExperimentCohort: (id, b) => call("POST", `/experiments/${enc(id)}/cohort`, newKey(), b),
  recordExperimentObservation: (id, b) =>
    call("POST", `/experiments/${enc(id)}/observations`, newKey(), b),
  decideExperiment: (id, b) => call("POST", `/experiments/${enc(id)}/decisions`, newKey(), b),
  getOfferFunnels: (f) => call("GET", `/analytics/offers${q(f)}`),
  getQualificationAnalytics: (f) => call("GET", `/analytics/qualification${q(f)}`),
  getKpis: (f) => call("GET", `/analytics/kpis${q(f)}`),
  refreshAnalytics: () => call("POST", "/analytics/refresh", newKey(), {}),
  listTargets: () => call("GET", "/analytics/targets"),
  updateTarget: (k, b) => call("POST", `/analytics/targets/${enc(k)}`, newKey(), b),
  listReports: () => call("GET", "/analytics/reports"),
  saveReportCopy: (b) => call("POST", "/analytics/reports", newKey(), b),
  runReport: (id, f) => call("GET", `/analytics/reports/${enc(id)}/run${q(f)}`),
  listCrmPushes: (state) => call("GET", `/crm/pushes${query({ state })}`),
  retryCrmPush: (id) => call("POST", `/crm/pushes/${enc(id)}/retry`, newKey(), {}),
};
