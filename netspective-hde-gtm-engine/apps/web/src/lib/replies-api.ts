import { call, newKey } from "./catalogue-http.js";
import type { Finding, Statement } from "./content-api.js";

// Browser-side client for the reply inbox, buyer statements and reply drafts (contracts/engagement.openapi.yaml,
// feature 010). The assistant only suggests; every decision, approval and send is a person's, and the API refuses
// anything else.

export type Category =
  | "interested"
  | "question"
  | "not_now"
  | "wrong_person"
  | "not_interested"
  | "unsubscribe_request"
  | "out_of_office"
  | "auto_reply"
  | "other";
export const CATEGORY_TEXT: Record<Category, string> = {
  interested: "Interested",
  question: "Question",
  not_now: "Not now",
  wrong_person: "Wrong person (referral)",
  not_interested: "Not interested",
  unsubscribe_request: "Unsubscribe request",
  out_of_office: "Out of office",
  auto_reply: "Auto-reply",
  other: "Other",
};
export const DRAFTABLE: readonly Category[] = ["interested", "question", "not_now", "wrong_person"];
export const EXTRACT_TEXT: Record<string, string> = {
  problem: "Problem",
  impact: "Impact",
  owner: "Owner",
  champion: "Champion",
  economic_buyer: "Economic buyer",
  timing: "Timing",
  funding: "Funding",
  referral: "Referral",
  next_step: "Next step",
};

export interface ReplySummary {
  id: string;
  receivedAt: string;
  accountId: string | null;
  accountName: string | null;
  category: Category | null;
  categorySource: "assistant" | "operator" | null;
  hold: "none" | "held_phi" | "oversized";
  matched: boolean;
  read: boolean;
  unsubscribeRule: "matched" | "not_matched";
  optOutReview: "pending" | "confirmed" | "dismissed" | null;
  preview: string | null;
}
export interface Analysis {
  id: string;
  source: "assistant" | "operator";
  category: Category;
  confidence: string | null;
  rationale: string | null;
  injectionSuspected: boolean;
  droppedExtracts: number;
  setBy: string | null;
  createdAt: string;
}
export interface Extract {
  id: string;
  kind: string;
  text: string;
  quote: string;
  status: "suggested" | "confirmed" | "rejected";
  confirmedText: string | null;
  signalId: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
}
export interface Reply extends ReplySummary {
  messageId: string | null;
  contactId: string | null;
  matchMethod: "thread" | "address" | "manual" | "none";
  fromOtherAddress: boolean;
  subject: string | null;
  newText: string | null;
  attachments: number;
  autoSubmitted: boolean;
  analyses: Analysis[];
  extracts: Extract[];
  draftId: string | null;
}
export interface DraftVersion {
  versionNo: number;
  statements: Statement[];
  textHash: string;
  findings: Finding[];
  source: "human" | "assistant";
  createdBy: string;
  createdAt: string;
}
export interface Draft {
  id: string;
  replyId: string;
  state:
    "draft" | "blocked" | "approved" | "sending" | "sent" | "failed" | "unconfirmed" | "cancelled";
  currentVersionNo: number;
  lockNo: number;
  versions: DraftVersion[];
  approval: { versionNo: number; approverId: string; approvedAt: string } | null;
  covered: boolean;
  sends: { attemptNo: number; outcome: string; errorCode: string | null }[];
  refusal: string | null;
}
export type ReplyFilter =
  "all" | "unread" | "held" | "unmatched" | "optout_review" | "awaiting_approval";

export interface RepliesApi {
  list(filter: { filter?: ReplyFilter; category?: string }): Promise<{ items: ReplySummary[] }>;
  get(id: string): Promise<Reply>;
  markRead(id: string): Promise<Reply>;
  link(id: string, messageId: string): Promise<Reply>;
  classify(id: string, category?: Category): Promise<Reply>;
  decideOptOut(id: string, decision: "confirm" | "dismiss"): Promise<Reply>;
  decideExtract(
    id: string,
    body: { decision: "confirm" | "reject"; text?: string; reason?: string },
  ): Promise<Extract>;
  createDraft(replyId: string, statements?: Statement[]): Promise<Draft>;
  getDraft(id: string): Promise<Draft>;
  saveDraft(id: string, body: { statements: Statement[]; lockNo: number }): Promise<Draft>;
  approveDraft(id: string, versionNo: number): Promise<Draft>;
  sendDraft(id: string): Promise<Draft>;
  cancelDraft(id: string): Promise<Draft>;
}

const enc = encodeURIComponent;
const post = <T>(path: string, body?: unknown) => call<T>("POST", path, newKey(), body ?? {});

export const browserRepliesApi: RepliesApi = {
  list: (f) => {
    const q = new URLSearchParams(
      Object.entries(f).filter((e): e is [string, string] => Boolean(e[1])),
    ).toString();
    return call("GET", `/replies${q ? `?${q}` : ""}`);
  },
  get: (id) => call("GET", `/replies/${enc(id)}`),
  markRead: (id) => post(`/replies/${enc(id)}/read`),
  link: (id, messageId) => post(`/replies/${enc(id)}/link`, { messageId }),
  classify: (id, category) => post(`/replies/${enc(id)}/analyses`, category ? { category } : {}),
  decideOptOut: (id, decision) => post(`/replies/${enc(id)}/optout-review`, { decision }),
  decideExtract: (id, body) => post(`/reply-extracts/${enc(id)}/decision`, body),
  createDraft: (replyId, statements) =>
    post(`/replies/${enc(replyId)}/drafts`, statements ? { statements } : {}),
  getDraft: (id) => call("GET", `/reply-drafts/${enc(id)}`),
  saveDraft: (id, body) => call("PUT", `/reply-drafts/${enc(id)}`, newKey(), body),
  approveDraft: (id, versionNo) => post(`/reply-drafts/${enc(id)}/approve`, { versionNo }),
  sendDraft: (id) => post(`/reply-drafts/${enc(id)}/send`),
  cancelDraft: (id) => post(`/reply-drafts/${enc(id)}/cancel`),
};
