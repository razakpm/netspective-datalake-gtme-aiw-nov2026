import { CatalogueApiError, call } from "./catalogue-http.js";
import { visibleRoutes } from "./workspaces.js";

// Evidence resolvers (feature 013, ui-contracts section 4): each reference kind is read through an existing
// endpoint and normalised to one record. A kind with no resolver shows its kind and id. A record the API no
// longer returns is `unavailable`; any other failure is `error`, so a purge is never confused with an outage.

export type Get = <T>(path: string) => Promise<T>;
export const browserGet: Get = (path) => call("GET", path);

export interface EvidenceRef {
  kind: string;
  id: string;
  /** What a read needs beyond the id: the reply of an extract, the qualification of a fact. */
  context?: { replyId?: string; qualificationId?: string; accountId?: string };
  role?: "supporting" | "contradicting";
}

export interface ResolvedEvidence {
  ref: EvidenceRef;
  state: "resolved" | "unavailable" | "error" | "no_resolver";
  title: string;
  /** A stored status in the vocabulary of `evidenceLabel`, or a plain state of the record (approved, held). */
  status: string | null;
  source: string | null;
  date: string | null;
  href?: string;
}

const base = (
  ref: EvidenceRef,
  state: ResolvedEvidence["state"],
  title: string,
): ResolvedEvidence => ({
  ref,
  state,
  title,
  status: null,
  source: null,
  date: null,
});

/** A link only to a route the person's rights open. */
function link(permissions: readonly string[], pattern: string, path: string): string | undefined {
  return visibleRoutes(permissions).some((r) => r.path === pattern) ? path : undefined;
}

const FACT_STATUS: Record<string, string> = {
  confirmed: "buyer_confirmed",
  hypothesised: "unverified_assumption",
};
const EXTRACT_STATUS: Record<string, string> = {
  confirmed: "buyer_confirmed",
  suggested: "ai_hypothesis",
};
const enc = encodeURIComponent;

type Resolver = (
  ref: EvidenceRef,
  get: Get,
  permissions: readonly string[],
) => Promise<ResolvedEvidence>;

const RESOLVERS: Record<string, Resolver> = {
  async signal(ref, get, p) {
    const s = await get<{
      observation: string;
      evidenceStatus: string;
      source: { name: string };
      observedAt: string;
    }>(`/signals/${enc(ref.id)}`);
    return {
      ...base(ref, "resolved", s.observation),
      status: s.evidenceStatus,
      source: s.source.name,
      date: s.observedAt,
      href: link(p, "/signals", "/signals"),
    };
  },
  async hypothesis(ref, get, p) {
    const h = await get<{
      accountId: string;
      origin?: string;
      statement: string;
      createdAt?: string;
    }>(`/hypotheses/${enc(ref.id)}`);
    // An assistant proposal is an AI hypothesis; one a person wrote, until buyer evidence confirms it, is an unverified assumption.
    const status = h.origin === "analyst" ? "unverified_assumption" : "ai_hypothesis";
    return {
      ...base(ref, "resolved", h.statement),
      status,
      date: h.createdAt ?? null,
      href: link(p, "/accounts/[id]/workspace", `/accounts/${enc(h.accountId)}/workspace`),
    };
  },
  async workshop(ref, get, p) {
    const w = await get<{
      offerKey: string;
      state: string;
      scheduledAt: string | null;
      accountName?: string;
    }>(`/workshops/${enc(ref.id)}`);
    return {
      ...base(ref, "resolved", `${w.accountName ?? "Workshop"} (${w.offerKey})`),
      status: w.state,
      date: w.scheduledAt,
      href: link(p, "/workshops/[id]", `/workshops/${enc(ref.id)}`),
    };
  },
  async claim(ref, get, p) {
    const c = await get<{ text: string; status: string; draftedAt?: string }>(
      `/claims/${enc(ref.id)}`,
    );
    return {
      ...base(ref, "resolved", c.text),
      status: c.status,
      date: c.draftedAt ?? null,
      href: link(p, "/claims", "/claims"),
    };
  },
  async extract(ref, get, p) {
    const replyId = ref.context?.replyId;
    if (!replyId) return base(ref, "no_resolver", `${ref.kind} ${ref.id}`);
    const r = await get<{
      extracts: {
        id: string;
        text: string;
        status: string;
        decidedBy: string | null;
        decidedAt: string | null;
      }[];
    }>(`/replies/${enc(replyId)}`);
    const x = r.extracts.find((e) => e.id === ref.id);
    if (!x) return base(ref, "unavailable", ref.id);
    return {
      ...base(ref, "resolved", x.text),
      status: EXTRACT_STATUS[x.status] ?? null,
      source: x.decidedBy ? `Confirmed by ${x.decidedBy}` : null,
      date: x.decidedAt,
      href: link(p, "/replies/[id]", `/replies/${enc(replyId)}`),
    };
  },
  async qualification_fact(ref, get, p) {
    const qid = ref.context?.qualificationId;
    if (!qid) return base(ref, "no_resolver", `${ref.kind} ${ref.id}`);
    const q = await get<{
      facts: {
        id: string;
        dimension: string;
        status: string;
        source: string | null;
        occurredOn: string | null;
      }[];
    }>(`/qualifications/${enc(qid)}`);
    const f = q.facts.find((x) => x.id === ref.id);
    if (!f) return base(ref, "unavailable", ref.id);
    return {
      ...base(ref, "resolved", f.dimension.replaceAll("_", " ")),
      status: FACT_STATUS[f.status] ?? null,
      source: f.source,
      date: f.occurredOn,
      href: link(p, "/qualifications/[id]", `/qualifications/${enc(qid)}`),
    };
  },
};
RESOLVERS["reply_extract"] = RESOLVERS["extract"]!;
RESOLVERS["buyer_statement"] = RESOLVERS["extract"]!;
RESOLVERS["evaluation"] = RESOLVERS["qualification_fact"]!;

export async function resolveEvidence(
  ref: EvidenceRef,
  get: Get = browserGet,
  permissions: readonly string[] = [],
): Promise<ResolvedEvidence> {
  const resolver = RESOLVERS[ref.kind];
  if (!resolver) return base(ref, "no_resolver", `${ref.kind} ${ref.id}`);
  try {
    return await resolver(ref, get, permissions);
  } catch (e) {
    if (e instanceof CatalogueApiError && (e.status === 404 || e.status === 410))
      return base(ref, "unavailable", ref.id);
    return base(ref, "error", ref.id);
  }
}
