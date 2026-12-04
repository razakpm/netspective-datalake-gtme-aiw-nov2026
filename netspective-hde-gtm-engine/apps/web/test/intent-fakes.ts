import { vi } from "vitest";
import type { AccountIntent, Action, Assessment, IntentApi } from "../src/lib/intent-api.js";

// Feature 011 fakes for the screen tests. Synthetic data only.
export const ASSESSMENT: Assessment = {
  id: "as-1",
  accountId: "acc-northvale",
  versionNo: 2,
  dimensions: {
    icp_fit: {
      value: "strong (icp1)",
      status: "derived_interpretation",
      refs: [{ kind: "icp_assessment", id: "icp-1" }],
    },
    economic_buyer: { value: "unknown", status: "unknown", refs: [] },
    buyer_confirmed_pain: { value: "none", status: "unknown", refs: [] },
    rationale: { value: "Fit strong (icp1).", status: "derived_interpretation", refs: [] },
  },
  confidence: "medium",
  buyingStage: "problem_suspected",
  score: 63,
  rationale: "Fit strong (icp1). 1 supported hypothesis.",
  rulesVersion: "intent-rules-1",
  createdAt: "2026-12-04T09:00:00.000Z",
};
export const ACTION: Action = {
  id: "nba-1",
  accountId: "acc-northvale",
  accountName: "Northvale HIE",
  action: "invite_offer_1",
  target: { kind: "contact", id: "c-1" },
  urgency: "normal",
  confidence: "medium",
  ownerRole: "gtm_operator",
  approval: "decide",
  reviewAt: "2026-12-18T09:00:00.000Z",
  state: "open",
  assisted: false,
  noLongerAllowed: null,
  score: 63,
  assessmentId: "as-1",
  reason: "Invite to Offer 1.",
  why: {
    this: "The account fits ICP 1 and routing lists Offer 1 with room.",
    now: "Confidence is medium.",
    person: "It addresses the reachable contact.",
    wouldChange: "Room opening in a full offer would allow inviting to it.",
  },
  evidenceRefs: [{ kind: "hypothesis", id: "h-1" }],
  contradictingRefs: [{ kind: "signal", id: "s-contra" }],
  alternatives: [{ action: "offer_offer_5", reason: "Offer Offer 5" }],
  removed: [{ action: "invite_offer_6", rule: "icp_offer_mismatch" }],
  fallbackReason: null,
  model: null,
  promptVersion: null,
  snoozedUntil: null,
  supersededBy: null,
  supersededReason: null,
  inputsChangedAt: null,
  earlierRejection: null,
  decisions: [],
  rulesVersion: "intent-rules-1",
  createdAt: "2026-12-04T09:00:00.000Z",
};
export const INTENT: AccountIntent = {
  accountId: "acc-northvale",
  assessment: ASSESSMENT,
  action: ACTION,
  lastDecided: null,
};

export function fakeIntentApi(
  over: Partial<IntentApi> = {},
): IntentApi & Record<string, ReturnType<typeof vi.fn>> {
  return {
    accountIntent: vi.fn().mockResolvedValue(INTENT),
    history: vi.fn().mockResolvedValue({ assessments: [ASSESSMENT], actions: [ACTION] }),
    evaluate: vi.fn().mockResolvedValue(INTENT),
    evaluateAll: vi.fn().mockResolvedValue({ queued: 0 }),
    queue: vi.fn().mockResolvedValue({ items: [ACTION] }),
    action: vi.fn().mockResolvedValue(ACTION),
    decide: vi.fn().mockResolvedValue({ ...ACTION, state: "accepted" }),
    ...over,
  } as IntentApi & Record<string, ReturnType<typeof vi.fn>>;
}
