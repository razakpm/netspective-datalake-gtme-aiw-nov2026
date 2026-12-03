import { call, newKey } from "./catalogue-http.js";

// Browser-side client for content opportunities and assets (contracts/content.openapi.yaml, feature 009).
// Nothing here sends a message or approves on anyone's behalf: the API checks every permission.

export type StatementKind = "substantive" | "fact" | "framing" | "question" | "cta";
export interface StatementInput {
  kind: "role" | "public_fact" | "recipient_provided";
  ref: string;
}
export interface Statement {
  id: string;
  kind: StatementKind;
  text: string;
  claimId?: string;
  claimVersionNo?: number;
  inputs?: StatementInput[];
}
export interface Parts {
  core: Statement[];
  persona: Statement[];
  account: Statement[];
}
export interface Finding {
  code: string;
  severity: "blocking" | "advice";
  statementId: string | null;
  message?: string;
  suggestion: string | null;
}
export interface OpportunitySource {
  kind: "hypothesis" | "signal" | "evidence";
  refId: string;
  role: "supporting" | "contradicting";
}
export interface Opportunity {
  id: string;
  icpKey: string;
  personaKey: string;
  offerId: string;
  substantivePoint: string;
  themeKey: string | null;
  status: "idea" | "drafting" | "in_review" | "approved" | "retired";
  sources: OpportunitySource[];
  flags: string[];
  history?: {
    fromStatus: string | null;
    toStatus: string;
    reason: string | null;
    changedBy: string;
    changedAt: string;
  }[];
  lockNo: number;
  createdAt: string;
}
export interface ContentVersion {
  id: string;
  versionNo: number;
  parts: Parts;
  textHash: string;
  source: "human" | "assistant";
  model: string | null;
  changeReason: string | null;
  findings: Finding[];
  reviewStatus: "needs_review" | "approved" | "rejected" | "approval_lapsed";
  reliesOnClaims: { claimId: string; usable: boolean }[];
  createdBy: string;
  createdAt: string;
}
export interface ContentAsset {
  id: string;
  opportunityId: string;
  title: string;
  currentVersionNo: number;
  versions: ContentVersion[];
  lockNo: number;
  assistant?: { dropped: number; codes: string[] };
}
export interface CheckResult {
  findings: Finding[];
  blocking: boolean;
  phraseListVersion: number;
}
export interface CreateOpportunity {
  icpKey: string;
  personaKey: string;
  offerId: string;
  substantivePoint: string;
  themeKey?: string;
  sources: OpportunitySource[];
}

export interface ContentApi {
  listOpportunities(filter: {
    status?: string;
    icpKey?: string;
    offerId?: string;
  }): Promise<{ items: Opportunity[] }>;
  createOpportunity(body: CreateOpportunity): Promise<Opportunity>;
  getOpportunity(id: string): Promise<Opportunity>;
  transition(
    id: string,
    body: { to: string; reason?: string; lockNo: number },
  ): Promise<Opportunity>;
  createAsset(opportunityId: string, body: { title?: string; parts: Parts }): Promise<ContentAsset>;
  requestDraft(opportunityId: string, assetId?: string): Promise<ContentAsset>;
  getAsset(id: string): Promise<ContentAsset>;
  saveVersion(
    id: string,
    body: { parts: Parts; changeReason: string; lockNo: number; title?: string },
  ): Promise<ContentAsset>;
  check(body: { parts: Parts; offerId?: string }): Promise<CheckResult>;
  review(
    versionId: string,
    body: { decision: "approved" | "rejected"; reason?: string },
  ): Promise<unknown>;
}

const enc = encodeURIComponent;
const post = <T>(path: string, body?: unknown) => call<T>("POST", path, newKey(), body ?? {});
const query = (filter: Record<string, string | undefined>) => {
  const q = new URLSearchParams(
    Object.entries(filter).filter((e): e is [string, string] => Boolean(e[1])),
  ).toString();
  return q ? `?${q}` : "";
};

export const browserContentApi: ContentApi = {
  listOpportunities: (filter) => call("GET", `/content-opportunities${query(filter)}`),
  createOpportunity: (body) => post("/content-opportunities", body),
  getOpportunity: (id) => call("GET", `/content-opportunities/${enc(id)}`),
  transition: (id, body) => post(`/content-opportunities/${enc(id)}/transition`, body),
  createAsset: (id, body) => post(`/content-opportunities/${enc(id)}/assets`, body),
  requestDraft: (id, assetId) =>
    post(`/content-opportunities/${enc(id)}/drafts`, assetId ? { assetId } : {}),
  getAsset: (id) => call("GET", `/content-assets/${enc(id)}`),
  saveVersion: (id, body) => call("PUT", `/content-assets/${enc(id)}`, newKey(), body),
  check: (body) => post("/content-checks", body),
  review: (versionId, body) => post(`/content-versions/${enc(versionId)}/review`, body),
};

export const STATUS_TEXT: Record<Opportunity["status"], string> = {
  idea: "Idea",
  drafting: "Drafting",
  in_review: "In review",
  approved: "Approved",
  retired: "Retired",
};
export const FLAG_TEXT: Record<string, string> = {
  source_stale: "A source is no longer current",
  source_rejected: "A source was rejected",
  offer_unavailable: "The offer is not available or is full",
  icp_not_active: "The ICP is not active",
};
export const REVIEW_TEXT: Record<ContentVersion["reviewStatus"], string> = {
  needs_review: "Needs review",
  approved: "Approved",
  rejected: "Rejected",
  approval_lapsed: "Approval lapsed: a claim it relies on is no longer usable",
};
export const KIND_TEXT: Record<StatementKind, string> = {
  substantive: "Substantive point",
  fact: "Fact (approved claim)",
  framing: "Framing",
  question: "Question",
  cta: "Call to action",
};
export const INPUT_TEXT: Record<StatementInput["kind"], string> = {
  role: "Their role",
  public_fact: "A public fact",
  recipient_provided: "What they told us",
};
/** Example themes: hypotheses that only pre-fill the form (spec FR-004). */
export const THEMES = [
  {
    key: "sender_onboarding_friction",
    label: "Sender onboarding friction",
    point: "Where sender onboarding slows, and what an integration lead can check first.",
  },
  {
    key: "ig_change_churn",
    label: "Implementation-guide change churn",
    point: "How an implementation guide change turns into rework for every connected sender.",
  },
  {
    key: "stalled_pilot_input_traceability",
    label: "Stalled pilot input traceability",
    point: "Why an AI pilot stalls when nobody can trace which inputs fed it.",
  },
  {
    key: "ccda_to_fhir_mapping",
    label: "CCDA-to-FHIR mapping decisions",
    point: "The mapping decisions that decide whether converted records can be trusted.",
  },
];
