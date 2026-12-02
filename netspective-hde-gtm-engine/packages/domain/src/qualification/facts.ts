import { z } from "zod";
import {
  FUNDING_CATEGORIES,
  isPersonDimension,
  needsBuyerStatement,
  SOURCES,
  type FactRow,
  type FactStatus,
  type Source,
} from "./dimensions.js";

// Qualification facts and their change rules (feature 008, spec FR-002 to FR-009, research R-02 to R-04).
// Pure: a person's name and role are only what a human typed (the function never sees a job title), a
// confirmation needs a source, a date and evidence, the five rule-bearing dimensions need a statement by
// someone at the buyer organisation, and a value change on a confirmed fact returns it to hypothesised.

const text = (max: number) => z.string().trim().min(3).max(max);
export const PersonValueSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    role: z.string().trim().min(2).max(120),
    contactId: z.string().min(1).max(100).optional(),
    /** A guess at the stakeholder's role, kept apart from the role the buyer confirmed. No rule reads it. */
    inferredRole: z.string().trim().min(2).max(120).optional(),
  })
  .strict();
export const TextValueSchema = (max: number) => z.object({ text: text(max) }).strict();
export const CategoryValueSchema = z.object({ category: z.enum(FUNDING_CATEGORIES) }).strict();
export const ProblemValueSchema = z
  .object({ problemStatementId: z.string().min(1).max(100) })
  .strict();

export type FactValue =
  | {
      name: string;
      role: string;
      contactId?: string | undefined;
      inferredRole?: string | undefined;
    }
  | { text: string }
  | { category: (typeof FUNDING_CATEGORIES)[number] }
  | { problemStatementId: string };

/** The schema a value must satisfy for a dimension. */
export function valueSchemaFor(dimension: FactRow): z.ZodType<FactValue> {
  if (isPersonDimension(dimension)) return PersonValueSchema as z.ZodType<FactValue>;
  if (dimension === "funding_path") return CategoryValueSchema as z.ZodType<FactValue>;
  if (dimension === "problem") return ProblemValueSchema as z.ZodType<FactValue>;
  return TextValueSchema(dimension === "impact" ? 500 : 300) as z.ZodType<FactValue>;
}

/** What a stored piece of evidence says about itself when read. */
export interface EvidenceInfo {
  id: string;
  /** A record of status buyer_confirmed, or a note a person attested as made by the buyer organisation. */
  buyerStatement: boolean;
  flagged: boolean;
  /** The record behind it was removed by retention. */
  removed: boolean;
  /** A newer evidence record of status contradictory exists for the same account and topic. */
  contradicted: boolean;
}

/** A fact needs review when its evidence is flagged, removed or contradicted; its status never changes by itself. */
export const needsReview = (evidence: readonly EvidenceInfo[]): boolean =>
  evidence.some((e) => e.flagged || e.removed || e.contradicted);

export interface FactSnapshot {
  status: FactStatus;
  value: FactValue | null;
  source: Source | null;
  occurredOn: string | null;
  versionNo: number;
  lockNo: number;
}

export interface FactChange {
  action: "record" | "confirm";
  dimension: FactRow;
  current: FactSnapshot;
  /** The lock number the caller last read. */
  lockNo: number;
  status?: FactStatus | undefined;
  value?: unknown;
  basis?: string | undefined;
  source?: Source | undefined;
  occurredOn?: string | undefined;
  changeReason?: string | undefined;
  /** The evidence the caller links to this version. */
  evidence: readonly EvidenceInfo[];
  /** The workshop's session date, and today, both as yyyy-mm-dd. */
  sessionDate: string | null;
  today: string;
}

export interface NextFact {
  status: FactStatus;
  value: FactValue | null;
  source: Source | null;
  occurredOn: string | null;
  basis: string | null;
  changeReason: string | null;
  versionNo: number;
  /** True when a confirmed fact was returned to hypothesised because its value changed. */
  resetByValueChange: boolean;
}

export type FactChangeResult = { ok: true; next: NextFact } | { ok: false; codes: string[] };

const sameValue = (a: FactValue | null, b: FactValue | null): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

const isDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value);

function dateCodes(change: FactChange, source: Source | undefined, date: string | undefined) {
  if (source === undefined || date === undefined || !isDate(date)) return ["date_invalid"];
  if (date > change.today) return ["date_invalid"];
  const session = change.sessionDate;
  if (session !== null) {
    if (source === "workshop" && date !== session) return ["date_invalid"];
    if (source !== "workshop" && date < session) return ["date_invalid"];
  }
  return [];
}

export function applyFactChange(change: FactChange): FactChangeResult {
  const codes: string[] = [];
  const refuse = (...more: string[]): FactChangeResult => ({
    ok: false,
    codes: [...new Set([...codes, ...more])],
  });
  if (change.lockNo !== change.current.lockNo) return refuse("stale_version");

  const status: FactStatus =
    change.action === "confirm" ? "confirmed" : (change.status ?? "unknown");
  if (change.action === "record" && status === "confirmed") return refuse("use_confirm");
  if (!(["confirmed", "hypothesised", "unknown", "none"] as const).includes(status)) {
    return refuse("status_invalid");
  }
  if (status === "none" && change.dimension !== "funding_path") {
    return refuse("none_funding_path_only");
  }
  if (change.source !== undefined && !(SOURCES as readonly string[]).includes(change.source)) {
    codes.push("source_required");
  }

  const nextVersion = change.current.versionNo + 1;
  // Replacing something a person recorded needs a reason; the first recording over unknown rests on its basis.
  const needsReason = change.current.status !== "unknown";
  const reason = change.changeReason?.trim();
  if (needsReason && (reason === undefined || reason.length < 3))
    codes.push("change_reason_required");

  // ---- value ---------------------------------------------------------------------------------
  let value: FactValue | null = null;
  if (status === "unknown") {
    if (change.value !== undefined) codes.push("value_not_allowed");
  } else if (status === "none") {
    if (change.value !== undefined) codes.push("value_not_allowed");
  } else {
    const given = change.value !== undefined ? change.value : change.current.value;
    if (given === undefined || given === null) {
      codes.push("value_required");
    } else {
      const parsed = valueSchemaFor(change.dimension).safeParse(given);
      if (parsed.success) value = parsed.data;
      else codes.push(isPersonDimension(change.dimension) ? "name_required" : "value_invalid");
    }
  }

  // ---- evidence, source and date -------------------------------------------------------------
  const linked = change.evidence;
  const needsEvidence = status === "confirmed" || status === "none" || status === "hypothesised";
  if (needsEvidence && linked.length === 0) codes.push("evidence_required");
  if (status === "hypothesised") {
    if ((change.basis?.trim().length ?? 0) < 3) codes.push("basis_required");
    if (change.source !== undefined || change.occurredOn !== undefined) {
      codes.push(...dateCodes(change, change.source, change.occurredOn));
    }
  }
  if (status === "confirmed" || status === "none") {
    if (change.source === undefined) codes.push("source_required");
    else codes.push(...dateCodes(change, change.source, change.occurredOn));
    if (
      linked.length > 0 &&
      needsBuyerStatement(change.dimension) &&
      !linked.some((e) => e.buyerStatement)
    ) {
      codes.push("buyer_statement_required");
    }
  }
  if (codes.length > 0) return refuse();

  // ---- the next version ----------------------------------------------------------------------
  const resetByValueChange =
    change.current.status === "confirmed" &&
    status === "hypothesised" &&
    !sameValue(value, change.current.value);
  return {
    ok: true,
    next: {
      status,
      value,
      source: change.source ?? null,
      occurredOn: change.occurredOn ?? null,
      basis: change.basis?.trim() ?? null,
      changeReason: reason ?? null,
      versionNo: nextVersion,
      resetByValueChange,
    },
  };
}
