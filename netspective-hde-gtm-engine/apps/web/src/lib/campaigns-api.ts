import { call, newKey } from "./catalogue-http.js";
import type { Finding, Statement } from "./content-api.js";

// Browser-side client for campaigns, messages and email settings (contracts/content.openapi.yaml, feature
// 009). Queueing needs an approval record over the exact messages; the API refuses anything else.

export interface RationalePart {
  text: string;
  evidenceRefs: string[];
  contradictingRefs: string[];
}
export interface Eligibility {
  eligible: boolean;
  reasons: string[];
  ruleVersion: string;
  checks: { rule: string; result: "pass" | "fail"; fact?: string; recordedOn: string | null }[];
}
export interface Recipient {
  id: string;
  accountId: string;
  contactId: string;
  displayName: string | null;
  state: "included" | "excluded" | "skipped" | "sent" | "failed" | "unconfirmed";
  rationale: {
    person: RationalePart;
    offer: RationalePart;
    now: RationalePart;
    wouldChange: RationalePart;
  };
  usesUncertainHypothesis: boolean;
  eligibility: Eligibility;
  lastSendCheck: Eligibility | null;
}
export interface Approval {
  id: string;
  campaignId: string;
  decision: "approve" | "reject";
  approverId: string;
  authorId: string;
  reasons: string[];
  ruleVersion: string;
  claims: string[];
  messageIds: string[];
  reason: string | null;
  decidedAt: string;
}
export interface Campaign {
  id: string;
  name: string;
  icpKey: string;
  offerId: string;
  assetId: string;
  contentVersionNo: number;
  kind: "first_time" | "repeat";
  approvalReasons: string[];
  state: "draft" | "awaiting_approval" | "approved" | "sending" | "completed" | "cancelled";
  recipients: Recipient[];
  approval: Approval | null;
  notices: string[];
  lockNo: number;
  createdBy: string;
  createdAt: string;
}
export interface Message {
  id: string;
  campaignRecipientId: string;
  messageVersion: number;
  state: string;
  subject: string;
  html: string;
  text: string;
  personal: Statement[];
  headerNames: string[];
  findings: Finding[];
  approvalReasons: string[];
  covered: boolean;
  skipCode: string | null;
  providerMessageId: string | null;
  deliveryEvents: { kind: string; code: string | null; occurredAt: string }[];
}
export interface EmailStatus {
  sendingOn: boolean;
  provider: "fake" | "mailpit" | "ses";
  senderVerified: boolean;
  policyVersionNo?: number;
  coveredJurisdictions?: string[];
  limits: { perSecond: number; perHour: number; perDomainPerHour: number };
}
export interface SenderIdentity {
  id: string;
  versionNo: number;
  fromName: string;
  sendingSubdomain: string;
  replyTo: string;
  postalAddress: string;
  verified: boolean;
  dkimVerified: boolean;
  checkedAt: string | null;
}
export interface Policy {
  id: string;
  versionNo: number;
  coveredJurisdictions: string[];
  rationale: string;
  status: "proposed" | "approved";
  proposedBy: string;
  proposedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
}

export interface CampaignsApi {
  list(filter: { state?: string; kind?: string }): Promise<{ items: Campaign[] }>;
  create(body: {
    name: string;
    icpKey: string;
    offerId: string;
    assetId: string;
    contentVersionNo: number;
  }): Promise<Campaign>;
  get(id: string): Promise<Campaign>;
  addRecipients(
    id: string,
    body: { contacts: { contactId: string; accountId: string }[]; lockNo: number },
  ): Promise<Campaign>;
  removeRecipient(id: string, recipientId: string): Promise<Campaign>;
  evaluate(id: string): Promise<Campaign>;
  submit(id: string): Promise<Campaign>;
  decide(id: string, body: { decision: "approve" | "reject"; reason?: string }): Promise<Approval>;
  send(id: string): Promise<Campaign>;
  cancel(id: string, reason: string): Promise<Campaign>;
  messages(id: string): Promise<{ items: Message[] }>;
  message(id: string): Promise<Message>;
  editPersonalisation(id: string, personal: Statement[]): Promise<Message>;
  status(): Promise<EmailStatus>;
  identity(): Promise<SenderIdentity>;
  saveIdentity(body: {
    fromName: string;
    sendingSubdomain: string;
    replyTo: string;
    postalAddress: string;
  }): Promise<SenderIdentity>;
  verifyIdentity(): Promise<SenderIdentity>;
  policies(): Promise<{ items: Policy[] }>;
  proposePolicy(body: {
    coveredJurisdictions: string[];
    rules: Record<string, unknown>;
    rationale: string;
  }): Promise<Policy>;
  approvePolicy(id: string): Promise<Policy>;
}

const enc = encodeURIComponent;
const post = <T>(path: string, body?: unknown) => call<T>("POST", path, newKey(), body ?? {});

export const browserCampaignsApi: CampaignsApi = {
  list: (filter) => {
    const q = new URLSearchParams(
      Object.entries(filter).filter((e): e is [string, string] => Boolean(e[1])),
    ).toString();
    return call("GET", `/campaigns${q ? `?${q}` : ""}`);
  },
  create: (body) => post("/campaigns", body),
  get: (id) => call("GET", `/campaigns/${enc(id)}`),
  addRecipients: (id, body) => post(`/campaigns/${enc(id)}/recipients`, body),
  removeRecipient: (id, rid) => post(`/campaigns/${enc(id)}/recipients/${enc(rid)}/remove`),
  evaluate: (id) => post(`/campaigns/${enc(id)}/evaluate`),
  submit: (id) => post(`/campaigns/${enc(id)}/submit`),
  decide: (id, body) => post(`/campaigns/${enc(id)}/approvals`, body),
  send: (id) => post(`/campaigns/${enc(id)}/send`),
  cancel: (id, reason) => post(`/campaigns/${enc(id)}/cancel`, { reason }),
  messages: (id) => call("GET", `/campaigns/${enc(id)}/messages`),
  message: (id) => call("GET", `/messages/${enc(id)}`),
  editPersonalisation: (id, personal) =>
    call("PUT", `/messages/${enc(id)}/personalisation`, newKey(), { personal }),
  status: () => call("GET", "/email/status"),
  identity: () => call("GET", "/email/sender-identity"),
  saveIdentity: (body) => call("PUT", "/email/sender-identity", newKey(), body),
  verifyIdentity: () => post("/email/sender-identity/verify"),
  policies: () => call("GET", "/email/compliance-policies"),
  proposePolicy: (body) => post("/email/compliance-policies", body),
  approvePolicy: (id) => post(`/email/compliance-policies/${enc(id)}/approve`),
};

export const REASON_TEXT: Record<string, string> = {
  account_suppressed: "Account suppressed",
  contact_suppressed: "Contact suppressed",
  unsubscribed: "Unsubscribed",
  permission_refused: "No permission to contact (refused or withdrawn)",
  account_excluded: "Account excluded from the ICP",
  fit_not_priority: "ICP fit is not a priority",
  personal_email: "Personal email address",
  contact_erased: "Contact erased",
  hard_bounce: "Address hard-bounced",
  complaint: "Recipient complained",
  jurisdiction_not_covered: "Country not covered by the approved email policy",
};
export const APPROVAL_REASON_TEXT: Record<string, string> = {
  first_time_campaign: "First campaign for this offer and ICP",
  high_value_personalised: "Personalised for a high-value account",
  case_study_evidence: "Relies on internal case-study evidence",
  uncertain_hypothesis: "Rests on a hypothesis that is not validated",
};
export const NOTICE_TEXT: Record<string, string> = {
  sending_off: "Sending is switched off: queued messages wait.",
  sender_not_verified: "The sender identity is not verified.",
  approval_voided: "A message changed after approval and needs approval again.",
  claim_lapsed: "A claim the content relies on is no longer usable.",
  capacity_exhausted: "The offer is full for this period.",
  provider_unavailable: "The email provider is unavailable; messages keep waiting.",
};
export const STATE_TEXT: Record<Campaign["state"], string> = {
  draft: "Draft",
  awaiting_approval: "Awaiting approval",
  approved: "Approved",
  sending: "Sending",
  completed: "Completed",
  cancelled: "Cancelled",
};
