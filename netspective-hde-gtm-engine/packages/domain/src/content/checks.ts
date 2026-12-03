import { normaliseForCompare } from "../claims/normalise.js";
import { guardValue } from "../privacy/guard.js";
import { personalisationFindings, type PersonalisationContext } from "./personalisation.js";
import { statementsOf, type Parts } from "./statements.js";

// The content checks (feature 009, research R-04), in one deterministic bundle that never calls a model and
// treats text the same whoever wrote it: restricted claims, unsupported facts, claim state, structure,
// personalisation, and the boundary (PHI guard and prices). Pure: the feature 005 linter and the state of
// the linked claims are passed in as data.

export type ContentFindingCode =
  | "restricted_claim_uncovered"
  | "fact_unsupported"
  | "claim_not_usable"
  | "no_substantive_before_cta"
  | "cta_offer_unavailable"
  | "tracked_behaviour"
  | "private_inference"
  | "hypothesis_as_statement"
  | "personalisation_no_input"
  | "phi_guard"
  | "price_stated";

export interface Finding {
  code: string;
  severity: "blocking" | "advice";
  statementId: string | null;
  message: string;
  suggestion: string | null;
}

export interface LintFlag {
  class: string;
  rule: string;
  text: string;
  covered: boolean;
}

export interface ContentCheckContext extends PersonalisationContext {
  /** The feature 005 checker over one text, with each restricted flag marked covered or not. */
  lint: (text: string) => readonly LintFlag[];
  phraseListVersion: number;
  /** The claims the statements link to, as they are now. */
  claims: Readonly<Record<string, { text: string; usable: boolean } | undefined>>;
  /** Whether the offer the call to action names is active with capacity. */
  offerAvailable: boolean;
}

export interface ContentCheckResult {
  findings: Finding[];
  blocking: boolean;
  phraseListVersion: number;
}

const REMOVE =
  "Remove this statement, or replace it with an approved claim that has valid evidence.";
const MESSAGES: Record<ContentFindingCode, string> = {
  restricted_claim_uncovered:
    "A restricted claim is not covered by an approved claim with evidence.",
  fact_unsupported: "A fact must be an approved claim, word for word.",
  claim_not_usable: "The claim this fact relies on is no longer approved with valid evidence.",
  no_substantive_before_cta: "Give the reader something practical before the call to action.",
  cta_offer_unavailable: "The offer in the call to action is not available or is full.",
  tracked_behaviour: "A personal line refers to what the recipient did online.",
  private_inference: "A personal line states a private inference about the recipient.",
  hypothesis_as_statement: "A hypothesis is stated as a fact about the recipient.",
  personalisation_no_input: "A personal line has no allowed input.",
  phi_guard: "This text looks like patient information and cannot be stored.",
  price_stated: "Content may not state a price.",
};
const SUGGESTIONS: Partial<Record<ContentFindingCode, string>> = {
  restricted_claim_uncovered: REMOVE,
  fact_unsupported:
    "Pick the fact from the approved claims, or rewrite it as framing without the fact.",
  claim_not_usable: REMOVE,
  no_substantive_before_cta: "Add a substantive point before the call to action.",
  cta_offer_unavailable: "Point the call to action at an available offer, or wait for capacity.",
  phi_guard: "Remove the patient details.",
  price_stated: "Remove the price; pricing is discussed in a scoping conversation.",
};

const PRICE = [
  /[$€£]\s?\d/,
  /\b\d[\d,.]*\s?(usd|eur|gbp|dollars?|euros?|pounds?)\b/i,
  /\b(priced?\s+(at|of|is|from)|fees?\s+(of|are|is|start)|costs?\s+[$€£\d]|discount(s|ed)?|rate card)\b/i,
];

const finding = (
  code: ContentFindingCode,
  statementId: string | null,
  suggestion?: string | null,
): Finding => ({
  code,
  severity: "blocking",
  statementId,
  message: MESSAGES[code],
  suggestion: suggestion !== undefined ? suggestion : (SUGGESTIONS[code] ?? null),
});

export function checkContent(parts: Parts, ctx: ContentCheckContext): ContentCheckResult {
  const all = statementsOf(parts);
  const findings: Finding[] = [];

  // 1. Restricted claims.
  for (const { statement } of all) {
    if (ctx.lint(statement.text).some((f) => !f.covered)) {
      findings.push(finding("restricted_claim_uncovered", statement.id));
    }
  }
  // 2 and 3. Facts must be usable approved claims, word for word.
  for (const { statement } of all.filter((x) => x.statement.kind === "fact")) {
    const claim = statement.claimId ? ctx.claims[statement.claimId] : undefined;
    if (!claim || normaliseForCompare(claim.text) !== normaliseForCompare(statement.text)) {
      findings.push(finding("fact_unsupported", statement.id));
    } else if (!claim.usable) {
      findings.push(finding("claim_not_usable", statement.id));
    }
  }
  // 4. Structure.
  const order = all.map((x) => x.statement);
  const firstCta = order.findIndex((s) => s.kind === "cta");
  if (firstCta >= 0) {
    const cta = order[firstCta]!;
    if (!order.slice(0, firstCta).some((s) => s.kind === "substantive")) {
      findings.push(finding("no_substantive_before_cta", cta.id));
    }
    if (!ctx.offerAvailable) findings.push(finding("cta_offer_unavailable", cta.id));
  } else if (!order.some((s) => s.kind === "substantive")) {
    findings.push(finding("no_substantive_before_cta", null));
  }
  // 5. Personalisation.
  for (const { part, statement } of all) {
    if (part === "core") continue;
    for (const f of personalisationFindings(statement, ctx)) {
      findings.push(finding(f.code, f.statementId, f.suggestion));
    }
  }
  // 6. Boundary.
  for (const { statement } of all) {
    if (guardValue({ text: statement.text }).decision !== "allow") {
      findings.push(finding("phi_guard", statement.id));
    }
    if (PRICE.some((p) => p.test(statement.text)))
      findings.push(finding("price_stated", statement.id));
  }
  return {
    findings,
    blocking: findings.some((f) => f.severity === "blocking"),
    phraseListVersion: ctx.phraseListVersion,
  };
}
