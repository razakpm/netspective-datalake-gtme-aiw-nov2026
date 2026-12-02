import { vi } from "vitest";
import type {
  Assessment,
  Evaluation,
  Fact,
  Qualification,
  QualificationApi,
  QualificationSummary,
  ScopeRequest,
} from "../src/lib/qualification-api.js";

// Synthetic data and an injected client for the qualification screen tests.
export const summary = (over: Partial<QualificationSummary> = {}): QualificationSummary => ({
  id: "q1",
  workshopId: "w1",
  accountId: "a1",
  accountName: "Coastal HIE",
  offerId: "offer-1",
  offerKey: "offer-1",
  sqlMet: false,
  never: false,
  outcome: null,
  createdAt: "2026-12-02T10:00:00.000Z",
  ...over,
});

export const fact = (dimension: string, over: Partial<Fact> = {}): Fact => ({
  id: `f-${dimension}`,
  dimension,
  status: "unknown",
  source: null,
  occurredOn: null,
  basis: null,
  lockNo: 1,
  needsReview: false,
  evidence: [],
  history: [
    {
      versionNo: 1,
      status: "unknown",
      source: null,
      occurredOn: null,
      basis: null,
      changeReason: null,
      viaAssessmentId: null,
      evidenceIds: [],
      recordedBy: "lead-1",
      recordedAt: "2026-12-02T10:00:00.000Z",
    },
  ],
  ...over,
});

export const DIMENSIONS = [
  "problem",
  "impact",
  "owner",
  "champion",
  "economic_buyer",
  "urgency",
  "funding_path",
  "scope",
  "evidence_available",
  "next_step",
];

export const evaluation = (over: Partial<Evaluation> = {}): Evaluation => ({
  id: "ev1",
  ruleVersionNo: 1,
  sqlMet: false,
  never: false,
  neverReason: null,
  conditions: [
    {
      key: "economic_buyer_named_confirmed",
      met: false,
      why: "missing",
      wouldMeet:
        "Record the economic buyer and confirm it with a statement by the buyer organisation.",
    },
    {
      key: "funding_confirmed_in_session",
      met: true,
      why: "met",
      wouldMeet: null,
    },
  ],
  evaluatedAt: "2026-12-02T10:00:00.000Z",
  ...over,
});

export const qualification = (over: Partial<Qualification> = {}): Qualification => ({
  ...summary(),
  contactId: "c1",
  facts: DIMENSIONS.map((d) => fact(d)),
  evidence: [],
  fundingPath: {
    status: "unknown",
    category: null,
    budgetOwner: fact("budget_owner"),
    signalContext: [],
  },
  problemStatements: [],
  evaluation: evaluation(),
  outcomes: [],
  earlierQualificationIds: [],
  notices: [],
  ...over,
});

export const draft = (over: Partial<Assessment> = {}): Assessment => ({
  id: "d1",
  qualificationId: "q1",
  verdict: "defer",
  confidence: "medium",
  rationale: "Taken from the call notes.",
  reviewStatus: "unreviewed",
  ruleConflict: false,
  injectionFlagged: false,
  outOfDate: false,
  items: [
    {
      dimension: "impact",
      status: "hypothesised",
      value: { text: "New senders wait weeks" },
      basis: "Said on the call",
      noteQuotes: [],
      evidenceIds: [],
      contradictoryEvidenceIds: [],
    },
  ],
  confirmedFactIds: [],
  inferences: [],
  unknowns: ["Who owns the pilot"],
  dropped: 0,
  createdAt: "2026-12-02T10:00:00.000Z",
  ...over,
});

export const scopeRequest = (over: Partial<ScopeRequest> = {}): ScopeRequest => ({
  id: "s1",
  qualificationId: "q1",
  engagementTypeKey: "sender_readiness_sprint",
  state: "requested",
  supported: true,
  notice: null,
  currentRevisionNo: 1,
  lockNo: 1,
  withdrawReason: null,
  revisions: [
    {
      revisionNo: 1,
      formats: ["HL7 v2"],
      sources: ["Source system A"],
      senders: ["Sender A"],
      useCase: "Onboard senders faster",
      environment: "test environment",
      changeReason: null,
      editedAt: "2026-12-02T10:00:00.000Z",
    },
  ],
  createdAt: "2026-12-02T10:00:00.000Z",
  ...over,
});

/** Every call resolves to something harmless; a test replaces what it looks at. */
export function fakeQualificationApi(over: Partial<QualificationApi> = {}): QualificationApi {
  const done = () => vi.fn().mockResolvedValue({});
  return {
    list: vi.fn().mockResolvedValue({ items: [] }),
    due: vi.fn().mockResolvedValue({ items: [], targetBusinessDays: 5 }),
    open: vi.fn().mockResolvedValue(qualification()),
    get: vi.fn().mockResolvedValue(qualification()),
    addProblemStatement: done(),
    addEvidence: done(),
    flagEvidence: done(),
    recordFact: done(),
    confirmFact: done(),
    recordOutcome: done(),
    recordScopingCall: done(),
    requestAssessment: vi.fn().mockResolvedValue(draft()),
    assessments: vi.fn().mockResolvedValue({ items: [] }),
    acceptAssessment: vi.fn().mockResolvedValue(qualification()),
    dismissAssessment: vi.fn().mockResolvedValue(draft({ reviewStatus: "dismissed" })),
    scopeRequests: vi.fn().mockResolvedValue({ items: [] }),
    createScopeRequest: vi.fn().mockResolvedValue(scopeRequest()),
    reviseScopeRequest: vi.fn().mockResolvedValue(scopeRequest()),
    withdrawScopeRequest: vi.fn().mockResolvedValue(scopeRequest({ state: "withdrawn" })),
    sqlAnswer: vi.fn().mockResolvedValue({
      offerId: "offer-5",
      never: true,
      reason: "A download is first-party engagement.",
    }),
    ...over,
  };
}
