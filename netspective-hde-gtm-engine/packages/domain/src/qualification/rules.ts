import { z } from "zod";
import {
  CONDITION_KEYS,
  CONDITION_LABELS,
  type ConditionKey,
  type FactRow,
  type FactStatus,
  type Source,
} from "./dimensions.js";
import type { FactValue } from "./facts.js";

// The sales-qualified rules (feature 008, spec FR-012 to FR-015, research R-05). Plain, versioned,
// table-tested code: no model, no I/O, nothing imported from the AI contracts or providers (constitution
// IX). The rule set is data (which of the four conditions each offer needs), but what a condition means is
// code, and Offer 5 and any offer with no entry are never sales-qualified whatever a version says.

export const QUALIFICATION_OFFER_5 = "offer-5";

/** The facts a condition reads, as stored, plus whether any linked evidence is a buyer statement. */
export interface EvalFact {
  status: FactStatus;
  value: FactValue | null;
  source: Source | null;
  versionNo: number;
  buyerStatement: boolean;
}
export type EvalFacts = Partial<Record<FactRow, EvalFact>>;

export type WhyCode =
  "met" | "missing" | "unconfirmed" | "not_from_buyer" | "not_in_session" | "none_recorded";

export interface ConditionResult {
  key: ConditionKey;
  met: boolean;
  why: WhyCode;
  wouldMeet: string | null;
}

export interface RuleContent {
  offers: Record<string, { conditions: ConditionKey[] }>;
}
export interface RuleVersion {
  versionNo: number;
  content: RuleContent;
}

export interface QualificationEvaluationResult {
  ruleVersionNo: number;
  sqlMet: boolean;
  /** Offer 5, or an offer with no rule. */
  never: boolean;
  neverReason: string | null;
  conditions: ConditionResult[];
}

const SESSION_SOURCES: readonly (Source | null)[] = ["workshop", "call"];

const isNamed = (value: FactValue | null): boolean =>
  value !== null && "name" in value && value.name.trim().length > 0 && value.role.trim().length > 0;

type Why = Exclude<WhyCode, "met">;
const WOULD_MEET: Record<Why, (label: string) => string> = {
  missing: (label) =>
    `Record ${label.toLowerCase()} and confirm it with a statement by the buyer organisation.`,
  unconfirmed: (label) =>
    `Confirm ${label.toLowerCase()} with a statement by someone at the buyer organisation.`,
  not_from_buyer: () => "Add evidence of a statement made by someone at the buyer organisation.",
  not_in_session: () =>
    "Confirm it in the workshop or in a call with the buyer; an email alone does not count.",
  none_recorded: () =>
    "A funding path recorded as none does not meet this. Record a confirmed funding path if one exists.",
};

function read(fact: EvalFact | undefined, options: { person: boolean; session: boolean }): WhyCode {
  if (!fact) return "missing";
  if (fact.status === "none") return "none_recorded";
  if (fact.status === "hypothesised") return "unconfirmed";
  if (fact.status !== "confirmed") return "missing";
  if (options.person && !isNamed(fact.value)) return "missing";
  if (options.session && !SESSION_SOURCES.includes(fact.source)) return "not_in_session";
  if (!fact.buyerStatement) return "not_from_buyer";
  return "met";
}

const CONDITIONS: Record<ConditionKey, (facts: EvalFacts) => WhyCode> = {
  economic_buyer_named_confirmed: (f) => read(f.economic_buyer, { person: true, session: false }),
  funding_confirmed_in_session: (f) => read(f.funding_path, { person: false, session: true }),
  pilot_owner_named_confirmed: (f) => read(f.owner, { person: true, session: false }),
  budget_owner_named_confirmed: (f) => read(f.budget_owner, { person: true, session: false }),
};

function never(rule: RuleVersion, reason: string): QualificationEvaluationResult {
  return {
    ruleVersionNo: rule.versionNo,
    sqlMet: false,
    never: true,
    neverReason: reason,
    conditions: [],
  };
}

export function evaluateQualification(
  offerKey: string,
  facts: EvalFacts,
  rule: RuleVersion,
): QualificationEvaluationResult {
  if (offerKey === QUALIFICATION_OFFER_5) {
    return never(
      rule,
      "A download of the CCDA-to-FHIR register is first-party engagement, not qualification.",
    );
  }
  const entry = rule.content.offers[offerKey];
  if (!entry)
    return never(rule, "No rule is defined for this offer, so it cannot be sales-qualified.");
  const conditions = entry.conditions.map((key): ConditionResult => {
    const why = CONDITIONS[key](facts);
    return {
      key,
      met: why === "met",
      why,
      wouldMeet: why === "met" ? null : WOULD_MEET[why](CONDITION_LABELS[key]),
    };
  });
  return {
    ruleVersionNo: rule.versionNo,
    sqlMet: conditions.length > 0 && conditions.every((c) => c.met),
    never: false,
    neverReason: null,
    conditions,
  };
}

const RuleContentSchema = z
  .object({
    offers: z.record(
      z.string().min(1).max(80),
      z.object({ conditions: z.array(z.string()) }).strict(),
    ),
  })
  .strict();

/** A rule version names only the four conditions, lists at least one for each offer, and never covers Offer 5. */
export function validateRuleContent(raw: unknown): { ok: boolean; codes: string[] } {
  const parsed = RuleContentSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, codes: ["rule_invalid"] };
  const codes = new Set<string>();
  for (const [offer, entry] of Object.entries(parsed.data.offers)) {
    if (offer === QUALIFICATION_OFFER_5) codes.add("rule_offer_never");
    if (entry.conditions.length === 0) codes.add("rule_empty_conditions");
    for (const condition of entry.conditions) {
      if (!(CONDITION_KEYS as readonly string[]).includes(condition)) {
        codes.add("rule_unknown_condition");
      }
    }
  }
  return { ok: codes.size === 0, codes: [...codes] };
}
