import { z } from "zod";
import { environmentProblems, qualificationTextProblems } from "./wording.js";

// The in-scope content of a scope request (feature 008, spec FR-020 to FR-022, research R-09). Pure. A
// request names formats, sources, senders, a use case and an environment. There is no field for a price,
// staffing, a service level or a warranty, so a body that carries one is refused as an unknown field, and
// free text that states one is refused with its code.

export const ENGAGEMENT_TYPES = ["sender_readiness_sprint", "input_audit"] as const;
export type EngagementTypeKey = (typeof ENGAGEMENT_TYPES)[number];

/** The paid engagement that follows each offer's workshop (spec User Story 4). */
export function engagementTypeForOffer(offerId: string): EngagementTypeKey | null {
  if (offerId === "offer-1") return "sender_readiness_sprint";
  if (offerId === "offer-6") return "input_audit";
  return null;
}

const item = (max: number) => z.string().trim().min(2).max(max);
const ScopeSchema = z
  .object({
    formats: z.array(item(80)).max(12),
    sources: z.array(item(120)).max(8),
    senders: z.array(item(120)).max(20),
    useCase: z.string().trim().min(3).max(300),
    environment: z.string().trim().min(2).max(120),
  })
  .strict();
export type ScopeContent = z.infer<typeof ScopeSchema>;

export type ScopeResult = { ok: true; value: ScopeContent } | { ok: false; codes: string[] };

export function validateScope(engagementType: string, offerId: string, raw: unknown): ScopeResult {
  const codes: string[] = [];
  if (!(ENGAGEMENT_TYPES as readonly string[]).includes(engagementType)) {
    return { ok: false, codes: ["engagement_type_unknown"] };
  }
  if (engagementTypeForOffer(offerId) !== engagementType) codes.push("engagement_type_mismatch");

  const body = (raw ?? {}) as Record<string, unknown>;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, codes: [...codes, "scope_invalid"] };
  }
  if (engagementType === "input_audit") {
    if (typeof body["useCase"] !== "string" || body["useCase"].trim().length === 0) {
      codes.push("use_case_limit");
    }
    const sources = body["sources"];
    if (!Array.isArray(sources) || sources.length < 1 || sources.length > 2) {
      codes.push("sources_limit");
    }
  }
  const parsed = ScopeSchema.safeParse(raw);
  if (!parsed.success) {
    const extra = parsed.error.issues.some((i) => i.code === "unrecognized_keys");
    codes.push(extra ? "unknown_field" : "scope_invalid");
    return { ok: false, codes: [...new Set(codes)] };
  }
  const v = parsed.data;
  codes.push(
    ...qualificationTextProblems([
      v.useCase,
      ...v.formats,
      ...v.sources,
      ...v.senders,
      v.environment,
    ]),
    ...environmentProblems(v.environment),
  );
  if (codes.length > 0) return { ok: false, codes: [...new Set(codes)] };
  return { ok: true, value: v };
}
