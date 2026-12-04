import { call, newKey } from "./catalogue-http.js";

// Browser-side client for the engagement history and the webhook administration (contracts/
// engagement.openapi.yaml, feature 010). No response ever carries a secret or a raw body.

export interface EngagementEvent {
  id: string;
  accountId: string;
  contactId: string | null;
  category:
    | "external_signal"
    | "first_party_digital"
    | "human_confirmed_discovery"
    | "internal_delivery_capacity";
  kind: string;
  strength: number;
  reliable: boolean;
  weightsVersion: string;
  source: { type: string; ref: string };
  occurredAt: string;
}
export const CATEGORY_LABEL: Record<EngagementEvent["category"], string> = {
  external_signal: "External signal",
  first_party_digital: "First-party digital engagement",
  human_confirmed_discovery: "Human-confirmed discovery fact",
  internal_delivery_capacity: "Internal delivery or capacity signal",
};
export interface WebhookSource {
  key: string;
  sourceType: "ses_events" | "ses_inbound" | "generic_events" | "generic_inbound";
  verificationMode: "hmac_sha256" | "sns";
  enabled: boolean;
  secretConfigured: boolean;
  previousSecretUntil: string | null;
  topicArns: string[];
  windowSeconds: number;
  maxBodyBytes: number;
}
export interface WebhookEvent {
  id: string;
  source: string;
  deliveryId: string;
  receivedAt: string;
  verification: string;
  failureCode: string | null;
  processing: string;
  kind: string | null;
  duplicateCount: number;
  bodyRemoved?: boolean;
}
export interface SnsSubscription {
  id: string;
  source: string;
  topicArn: string;
  status: "pending" | "confirmed" | "refused";
  decidedBy: string | null;
  decidedAt: string | null;
}

export interface EngagementApi {
  accountHistory(
    id: string,
    filter: { category?: string; kind?: string },
  ): Promise<{ items: EngagementEvent[]; weightsVersion: string }>;
  contactHistory(
    id: string,
    filter: { category?: string },
  ): Promise<{ items: EngagementEvent[]; weightsVersion: string }>;
  sources(): Promise<{ items: WebhookSource[] }>;
  updateSource(
    key: string,
    body: Partial<{
      enabled: boolean;
      secretRef: string;
      topicArns: string[];
      windowSeconds: number;
      maxBodyBytes: number;
    }>,
  ): Promise<WebhookSource>;
  events(filter: { source?: string }): Promise<{ items: WebhookEvent[] }>;
  subscriptions(): Promise<{ items: SnsSubscription[] }>;
  decideSubscription(id: string, decision: "confirm" | "refuse"): Promise<SnsSubscription>;
}

const enc = encodeURIComponent;
const query = (f: Record<string, string | undefined>) => {
  const q = new URLSearchParams(
    Object.entries(f).filter((e): e is [string, string] => Boolean(e[1])),
  ).toString();
  return q ? `?${q}` : "";
};

export const browserEngagementApi: EngagementApi = {
  accountHistory: (id, f) => call("GET", `/accounts/${enc(id)}/engagement${query(f)}`),
  contactHistory: (id, f) => call("GET", `/contacts/${enc(id)}/engagement${query(f)}`),
  sources: () => call("GET", "/webhook-sources"),
  updateSource: (key, body) => call("PUT", `/webhook-sources/${enc(key)}`, newKey(), body),
  events: (f) => call("GET", `/webhook-events${query(f)}`),
  subscriptions: () => call("GET", "/sns-subscriptions"),
  decideSubscription: (id, decision) =>
    call("POST", `/sns-subscriptions/${enc(id)}/decision`, newKey(), { decision }),
};
