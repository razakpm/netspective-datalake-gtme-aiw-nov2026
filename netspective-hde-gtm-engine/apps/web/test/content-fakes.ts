import { vi } from "vitest";
import type { CampaignsApi, Campaign, Message } from "../src/lib/campaigns-api.js";
import type { ContentApi, ContentAsset, Opportunity } from "../src/lib/content-api.js";

// Synthetic fakes for the feature 009 screens.
export const opportunity = (over: Partial<Opportunity> = {}): Opportunity => ({
  id: "op1",
  icpKey: "icp1",
  personaKey: "integration_lead",
  offerId: "offer-1",
  substantivePoint: "Sender onboarding often slows at rejection review.",
  themeKey: null,
  status: "idea",
  sources: [{ kind: "hypothesis", refId: "h1", role: "supporting" }],
  flags: [],
  lockNo: 1,
  createdAt: "2026-12-03T10:00:00Z",
  ...over,
});
export const asset = (over: Partial<ContentAsset> = {}): ContentAsset => ({
  id: "as1",
  opportunityId: "op1",
  title: "A practical note on sender onboarding",
  currentVersionNo: 1,
  lockNo: 1,
  versions: [
    {
      id: "v1",
      versionNo: 1,
      parts: {
        core: [
          { id: "c1", kind: "substantive", text: "Rejection review is where onboarding slows." },
          {
            id: "c2",
            kind: "fact",
            text: "Sender onboarding often stalls at the rejection review step.",
            claimId: "cl1",
          },
          { id: "c3", kind: "framing", text: "We back every engagement with an SLA." },
        ],
        persona: [
          {
            id: "p1",
            kind: "framing",
            text: "Integration leads often own this.",
            inputs: [{ kind: "role", ref: "integration_lead" }],
          },
        ],
        account: [],
      },
      textHash: "h",
      source: "human",
      model: null,
      changeReason: null,
      findings: [
        {
          code: "restricted_claim_uncovered",
          severity: "blocking",
          statementId: "c3",
          message: "A restricted claim is not covered by an approved claim with evidence.",
          suggestion:
            "Remove this statement, or replace it with an approved claim that has valid evidence.",
        },
      ],
      reviewStatus: "needs_review",
      reliesOnClaims: [{ claimId: "cl1", usable: true }],
      createdBy: "author-1",
      createdAt: "2026-12-03T10:00:00Z",
    },
  ],
  ...over,
});
export function fakeContentApi(over: Partial<ContentApi> = {}): ContentApi {
  return {
    listOpportunities: vi.fn().mockResolvedValue({ items: [] }),
    createOpportunity: vi.fn().mockResolvedValue(opportunity()),
    getOpportunity: vi.fn().mockResolvedValue(opportunity()),
    transition: vi.fn().mockResolvedValue(opportunity()),
    createAsset: vi.fn().mockResolvedValue(asset()),
    requestDraft: vi.fn().mockResolvedValue(asset()),
    getAsset: vi.fn().mockResolvedValue(asset()),
    saveVersion: vi.fn().mockResolvedValue(asset()),
    check: vi.fn().mockResolvedValue({ findings: [], blocking: false, phraseListVersion: 1 }),
    review: vi.fn().mockResolvedValue({}),
    ...over,
  };
}
export const campaign = (over: Partial<Campaign> = {}): Campaign => ({
  id: "c1",
  name: "Offer 1 first wave",
  icpKey: "icp1",
  offerId: "offer-1",
  assetId: "as1",
  contentVersionNo: 1,
  kind: "first_time",
  approvalReasons: ["first_time_campaign"],
  state: "awaiting_approval",
  recipients: [
    {
      id: "r1",
      accountId: "a1",
      contactId: "ct1",
      displayName: null,
      state: "included",
      rationale: {
        person: {
          text: "Their recorded buyer role is Integration lead.",
          evidenceRefs: ["ct1"],
          contradictingRefs: [],
        },
        offer: {
          text: "The routing recommendation names Offer 1.",
          evidenceRefs: ["rec1"],
          contradictingRefs: [],
        },
        now: {
          text: "The hypothesis is validated.",
          evidenceRefs: ["h1"],
          contradictingRefs: ["s9"],
        },
        wouldChange: {
          text: "This recipient would be removed if the contact unsubscribes.",
          evidenceRefs: ["ct1"],
          contradictingRefs: [],
        },
      },
      usesUncertainHypothesis: false,
      eligibility: { eligible: true, reasons: [], ruleVersion: "eligibility-1", checks: [] },
      lastSendCheck: null,
    },
    {
      id: "r2",
      accountId: "a1",
      contactId: "ct-pat",
      displayName: null,
      state: "excluded",
      rationale: {
        person: { text: "", evidenceRefs: [], contradictingRefs: [] },
        offer: { text: "", evidenceRefs: [], contradictingRefs: [] },
        now: { text: "", evidenceRefs: [], contradictingRefs: [] },
        wouldChange: { text: "", evidenceRefs: [], contradictingRefs: [] },
      },
      usesUncertainHypothesis: false,
      eligibility: {
        eligible: false,
        reasons: ["unsubscribed"],
        ruleVersion: "eligibility-1",
        checks: [{ rule: "unsubscribed", result: "fail", recordedOn: "2026-12-01" }],
      },
      lastSendCheck: null,
    },
  ],
  approval: null,
  notices: [],
  lockNo: 2,
  createdBy: "author-1",
  createdAt: "2026-12-03T10:00:00Z",
  ...over,
});
export const message = (over: Partial<Message> = {}): Message => ({
  id: "m1",
  campaignRecipientId: "r1",
  messageVersion: 1,
  state: "awaiting_approval",
  subject: "A practical note on sender onboarding",
  html: "<p>Hello</p>",
  text: "Hello\n\n1 Example Street\n\nUnsubscribe: https://app.example.org/public/unsubscribe/t",
  personal: [],
  headerNames: ["List-Unsubscribe", "List-Unsubscribe-Post"],
  findings: [],
  approvalReasons: ["first_time_campaign"],
  covered: false,
  skipCode: null,
  providerMessageId: null,
  deliveryEvents: [],
  ...over,
});
export function fakeCampaignsApi(over: Partial<CampaignsApi> = {}): CampaignsApi {
  return {
    list: vi.fn().mockResolvedValue({ items: [] }),
    create: vi.fn().mockResolvedValue(campaign({ state: "draft" })),
    get: vi.fn().mockResolvedValue(campaign()),
    addRecipients: vi.fn().mockResolvedValue(campaign()),
    removeRecipient: vi.fn().mockResolvedValue(campaign()),
    evaluate: vi.fn().mockResolvedValue(campaign()),
    submit: vi.fn().mockResolvedValue(campaign()),
    decide: vi.fn().mockResolvedValue({}),
    send: vi.fn().mockResolvedValue(campaign({ state: "sending" })),
    cancel: vi.fn().mockResolvedValue(campaign({ state: "cancelled" })),
    messages: vi.fn().mockResolvedValue({ items: [message()] }),
    message: vi.fn().mockResolvedValue(message()),
    editPersonalisation: vi.fn().mockResolvedValue(message()),
    status: vi.fn().mockResolvedValue({
      sendingOn: false,
      provider: "fake",
      senderVerified: false,
      policyVersionNo: 1,
      coveredJurisdictions: ["US"],
      limits: { perSecond: 2, perHour: 200, perDomainPerHour: 20 },
    }),
    identity: vi.fn().mockRejectedValue(new Error("none")),
    saveIdentity: vi.fn().mockResolvedValue({}),
    verifyIdentity: vi.fn().mockResolvedValue({}),
    policies: vi.fn().mockResolvedValue({ items: [] }),
    proposePolicy: vi.fn().mockResolvedValue({}),
    approvePolicy: vi.fn().mockResolvedValue({}),
    ...over,
  };
}
