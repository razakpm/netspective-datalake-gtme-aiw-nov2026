import { vi } from "vitest";
import type {
  ExperimentDetail,
  Experiment,
  FunnelReport,
  KpiReport,
  Opportunity,
  OpportunityDetail,
  PipelineApi,
  ReportResult,
  SavedReport,
  Target,
} from "../src/lib/pipeline-api.js";

// Feature 012 fakes for the screen tests. Synthetic data only.
export const OPP: Opportunity = {
  id: "opp-1",
  accountId: "acc-northvale",
  accountName: "Northvale HIE",
  stage: "session_held",
  state: "open",
  offerKey: "offer-1",
  paidTypeKey: null,
  ownerUserId: null,
  previousId: null,
  flags: ["trigger_corrected"],
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-04T09:00:00.000Z",
  closedAt: null,
};
export const OPP_CLOSED: Opportunity = {
  ...OPP,
  id: "opp-2",
  accountName: "Riverbend Health",
  accountId: "acc-riverbend",
  stage: "deferred",
  state: "closed",
  flags: [],
  closedAt: "2026-12-05T09:00:00.000Z",
};
export const DETAIL: OpportunityDetail = {
  ...OPP,
  history: [
    {
      id: "h1",
      fromStage: null,
      toStage: "target_identified",
      mode: "auto",
      actorType: "system",
      actorId: null,
      reasonCode: null,
      notes: null,
      sourceEventId: "ev1",
      occurredAt: "2026-12-01T09:00:00.000Z",
    },
    {
      id: "h2",
      fromStage: "target_identified",
      toStage: "session_booked",
      mode: "inferred",
      actorType: "system",
      actorId: null,
      reasonCode: null,
      notes: null,
      sourceEventId: "ev2",
      occurredAt: "2026-12-03T09:00:00.000Z",
    },
    {
      id: "h3",
      fromStage: "session_booked",
      toStage: "session_held",
      mode: "manual",
      actorType: "human",
      actorId: "u-lead",
      reasonCode: "progress",
      notes: "Held in the room.",
      sourceEventId: null,
      occurredAt: "2026-12-04T09:00:00.000Z",
    },
  ],
  qualificationEvents: [
    {
      id: "q1",
      item: "funding_path",
      oldStatus: "unknown",
      newStatus: "confirmed",
      sourceKind: "qualification",
      sourceId: "qual-1",
      occurredAt: "2026-12-04T10:00:00.000Z",
    },
  ],
  outcomes: [],
  feedback: [
    {
      id: "f1",
      subjectKind: "offer",
      subjectId: "offer-1",
      source: "internal_observation",
      summary: "The session ran over time.",
      evidenceStatus: "observed",
      recordedBy: "u1",
      recordedAt: "2026-12-04T11:00:00.000Z",
    },
  ],
};
export const VALUE = {
  id: "v1",
  amountMinor: 4_500_000,
  currency: "USD",
  evidence: { kind: "buyer_statement", id: "s1" },
  note: null,
  recordedBy: "u-lead",
  recordedAt: "2026-12-04T12:00:00.000Z",
};

export const EXPERIMENT: Experiment = {
  id: "experiment-offer1-two-week-validation",
  key: "offer1-two-week-validation",
  name: "Offer 1 two-week validation",
  hypothesis: "Hypothesis: Offer 1 can be validated in two weeks.",
  design: {
    phases: [
      { key: "prep", fromDay: 1, toDay: 3, label: "Prepare the cohort and the script" },
      { key: "contact", fromDay: 3, toDay: 10, label: "Contact buyers and book sessions" },
      { key: "evaluate", fromDay: 10, toDay: 14, label: "Hold sessions and evaluate" },
    ],
    contactTarget: { min: 15, max: 20, status: "hypothesis" },
    sessionTarget: { min: 5, max: 6, status: "hypothesis" },
    interviewScript: {
      text: "Buyer Review question set — input required",
      status: "input_required",
    },
    windowDays: 14,
  },
  passBar: [
    { key: "sessions_held", threshold: 5, status: "hypothesis" },
    { key: "delay_and_owner", threshold: 3, status: "hypothesis" },
    { key: "agree_to_scoping", threshold: 2, status: "hypothesis" },
    { key: "funding_path", threshold: 1, status: "hypothesis" },
  ],
  startedOn: "2026-12-01",
  endsOn: "2026-12-15",
  state: "running",
  versionNo: 1,
};
export const EXPERIMENT_DETAIL: ExperimentDetail = {
  ...EXPERIMENT,
  cohort: [
    { id: "m1", accountId: "acc-1", contactId: "c-1", contactable: true },
    {
      id: "m2",
      accountId: "acc-2",
      contactId: "c-2",
      contactable: false,
      notContactableReason: "unsubscribed",
    },
  ],
  observations: [
    {
      id: "o1",
      kind: "note",
      text: "Called the account lead.",
      observedOn: "2026-12-02",
      recordedAt: "2026-12-02T10:00:00.000Z",
    },
  ],
  revisions: [],
  decisions: [],
  evaluation: {
    contactAttempts: 12,
    contactTarget: { min: 15, max: 20 },
    sessionsBooked: 5,
    computedAt: "2026-12-05T09:00:00.000Z",
    criteria: [
      {
        key: "sessions_held",
        threshold: 5,
        count: 4,
        state: "not_met",
        recordIds: ["w1", "w2", "w3", "w4"],
      },
      {
        key: "delay_and_owner",
        threshold: 3,
        count: 3,
        state: "incomplete",
        missing: ["w4"],
        recordIds: ["w1", "w2", "w3"],
      },
      {
        key: "agree_to_scoping",
        threshold: 2,
        count: 2,
        state: "met",
        recordIds: ["acc-1", "acc-2"],
      },
      { key: "funding_path", threshold: 1, count: 1, state: "met", recordIds: ["acc-1"] },
    ],
  },
};
export const EXPERIMENT_MET: ExperimentDetail = {
  ...EXPERIMENT_DETAIL,
  evaluation: {
    ...EXPERIMENT_DETAIL.evaluation,
    criteria: EXPERIMENT_DETAIL.evaluation.criteria.map((c) => ({
      ...c,
      state: "met" as const,
      missing: [],
    })),
  },
};

const TARGET: Target = {
  kpiKey: "offer1.booked_to_held",
  versionNo: 1,
  value: 70,
  status: "hypothesis",
  source: "guardrails",
  note: null,
  reviewedAt: "2026-12-04T00:00:00.000Z",
};
export const FILTERS = { from: "2026-12-01", to: "2026-12-31", icp: "all", offer: "all" } as const;
export const FUNNELS: FunnelReport = {
  filters: FILTERS,
  computedAt: "2026-12-05T09:00:00.000Z",
  funnels: {
    offer1: [
      {
        key: "offer1.requested",
        label: "Offer 1: Requested",
        definition: "Accounts that requested an Offer 1 session.",
        value: 5,
        display: "value",
        unit: "count",
        target: null,
      },
      {
        key: "offer1.booked",
        label: "Offer 1: Booked",
        definition: "Accounts with an Offer 1 session booked.",
        value: 4,
        display: "value",
        unit: "count",
        target: null,
        conversion: {
          key: "offer1.requested_to_booked",
          label: "requested to booked",
          definition: "Share.",
          value: 80,
          display: "value",
          unit: "percent",
          target: null,
        },
      },
      {
        key: "offer1.held",
        label: "Offer 1: Held",
        definition: "Accounts with an Offer 1 session held.",
        value: 3,
        display: "value",
        unit: "count",
        target: null,
        conversion: {
          key: "offer1.booked_to_held",
          label: "booked to held",
          definition: "Share.",
          value: 75,
          display: "value",
          unit: "percent",
          target: TARGET,
        },
      },
      {
        key: "offer1.scoping",
        label: "Offer 1: Scoping",
        definition: "Accounts with a scope request.",
        value: null,
        display: "no_data",
        unit: "count",
        target: null,
        conversion: {
          key: "offer1.held_to_scoping_adj",
          label: "held to scoping",
          definition: "Share.",
          value: null,
          display: "not_applicable",
          unit: "percent",
          target: null,
        },
      },
    ],
    offer6: [],
    offer5: [],
  },
};
export const KPIS: KpiReport = {
  filters: FILTERS,
  computedAt: "2026-12-05T09:00:00.000Z",
  groups: {
    icp_acquisition: [
      {
        key: "acquisition.icp_matched",
        label: "Accounts matching an ICP",
        definition: "Accounts assessed as a strong or possible fit.",
        value: 8,
        display: "value",
        unit: "count",
        target: null,
      },
    ],
    pipeline: [
      {
        key: "pipeline.value_sum.usd",
        label: "Buyer-confirmed value (USD)",
        definition: "The sum of current buyer-confirmed values.",
        value: 4_500_000,
        display: "value",
        unit: "minor_units",
        target: null,
      },
    ],
  },
};
export const REPORTS: SavedReport[] = [
  {
    id: "report-loss_defer_reasons",
    reportKey: "loss_defer_reasons",
    name: "Loss and deferral reasons",
    question: "Why are opportunities lost or deferred?",
    filters: {},
    system: true,
    ownerUserId: null,
  },
  {
    id: "copy-1",
    reportKey: "time_in_stage",
    name: "My time in stage",
    question: "How long do opportunities stay in each stage?",
    filters: { from: "2026-12-01", to: "2026-12-31" },
    system: false,
    ownerUserId: "u1",
  },
];
export const REPORT_RESULT: ReportResult = {
  report: REPORTS[0]!,
  filters: FILTERS,
  computedAt: "2026-12-05T09:00:00.000Z",
  columns: ["result", "reason", "opportunities"],
  rows: [
    { result: "lost", reason: "no_budget", opportunities: 3 },
    { result: "deferred", reason: "no_economic_buyer", opportunities: 2 },
  ],
};

export function fakePipelineApi(
  over: Partial<PipelineApi> = {},
): PipelineApi & Record<string, ReturnType<typeof vi.fn>> {
  return {
    listOpportunities: vi.fn().mockResolvedValue({ items: [OPP, OPP_CLOSED] }),
    openOpportunity: vi.fn().mockResolvedValue(OPP),
    getOpportunity: vi.fn().mockResolvedValue(DETAIL),
    moveOpportunityStage: vi.fn().mockResolvedValue({ ...DETAIL, stage: "scoping" }),
    correctOutcome: vi.fn().mockResolvedValue({}),
    recordFeedback: vi.fn().mockResolvedValue({}),
    recordOpportunityValue: vi.fn().mockResolvedValue(VALUE),
    listExperiments: vi.fn().mockResolvedValue({ items: [EXPERIMENT] }),
    createExperiment: vi.fn().mockResolvedValue(EXPERIMENT),
    getExperiment: vi.fn().mockResolvedValue(EXPERIMENT_DETAIL),
    startExperiment: vi.fn().mockResolvedValue(EXPERIMENT),
    reviseExperiment: vi.fn().mockResolvedValue(EXPERIMENT),
    changeExperimentCohort: vi.fn().mockResolvedValue([]),
    recordExperimentObservation: vi.fn().mockResolvedValue({}),
    decideExperiment: vi.fn().mockResolvedValue({}),
    getOfferFunnels: vi.fn().mockResolvedValue(FUNNELS),
    getQualificationAnalytics: vi.fn().mockResolvedValue(KPIS),
    getKpis: vi.fn().mockResolvedValue(KPIS),
    refreshAnalytics: vi
      .fn()
      .mockResolvedValue({ computedAt: "2026-12-05T10:00:00.000Z", ingested: 3 }),
    listTargets: vi.fn().mockResolvedValue({ items: [TARGET] }),
    updateTarget: vi
      .fn()
      .mockResolvedValue({ ...TARGET, versionNo: 2, value: 75, status: "measured" }),
    listReports: vi.fn().mockResolvedValue({ items: REPORTS }),
    saveReportCopy: vi.fn().mockResolvedValue(REPORTS[1]),
    runReport: vi.fn().mockResolvedValue(REPORT_RESULT),
    listCrmPushes: vi.fn().mockResolvedValue({ provider: "none", items: [] }),
    retryCrmPush: vi.fn().mockResolvedValue({}),
    ...over,
  } as PipelineApi & Record<string, ReturnType<typeof vi.fn>>;
}
