import RULES from "./personalisation-rules.json" with { type: "json" };
import type { Statement } from "./statements.js";

// Personalisation rules (feature 009, research R-05): patterns plus allowed inputs, plain code, no model.
// A personal line may use only the recipient's role, a public fact with its source, or what the recipient
// told us. Tracked behaviour, private inferences and a hypothesis stated as fact are refused with a neutral
// alternative. The patterns are versioned data (personalisation-rules.json), labelled hypotheses.

export type PersonalisationCode =
  | "tracked_behaviour"
  | "private_inference"
  | "hypothesis_as_statement"
  | "personalisation_no_input";

export const PERSONALISATION_RULES_VERSION = RULES.version;
export const PERSONALISATION_SUGGESTIONS = RULES.suggestions as Record<PersonalisationCode, string>;

const re = (p: string) => new RegExp(p, "i");
const SECOND = re(RULES.secondPerson);
const OBSERVER = re(RULES.tracked.observer);
const ACTION = re(RULES.tracked.action);
const TRACKED_DIRECT = RULES.tracked.direct.map(re);
const CLAIMERS = re(RULES.privateInference.claimers);
const TOPICS = re(RULES.privateInference.topics);
const PRIVATE_ALWAYS = RULES.privateInference.always.map(re);
const HYP_VERB = re(RULES.hypothesisAsStatement.verb);
const HYP_PROBLEM = re(RULES.hypothesisAsStatement.problem);
const HYP_SUBJECT = re(RULES.hypothesisAsStatement.subject);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const sentences = (text: string) =>
  text
    .split(/(?<=[.!?;])\s+/)
    .map((s) => s.trim().replace(/[‘’]/g, "'"))
    .filter(Boolean);

export interface PersonalisationContext {
  /** Names of the recipient's organisation: a problem asserted about them is a hypothesis stated as fact. */
  accountNames?: readonly string[];
}

/** The codes one line of text raises, regardless of its inputs. */
export function personalisationCodes(
  text: string,
  kind: Statement["kind"],
  ctx: PersonalisationContext = {},
): Exclude<PersonalisationCode, "personalisation_no_input">[] {
  const found = new Set<Exclude<PersonalisationCode, "personalisation_no_input">>();
  for (const s of sentences(text)) {
    const second = SECOND.test(s);
    if (TRACKED_DIRECT.some((p) => p.test(s)) || (second && OBSERVER.test(s) && ACTION.test(s))) {
      found.add("tracked_behaviour");
    }
    if (
      PRIVATE_ALWAYS.some((p) => p.test(s)) ||
      (second && TOPICS.test(s) && (CLAIMERS.test(s) || /^(your|you)\b/i.test(s)))
    ) {
      found.add("private_inference");
    }
    const names = (ctx.accountNames ?? []).filter((n) => n.trim().length > 1);
    const aboutThem =
      HYP_SUBJECT.test(s) || names.some((n) => new RegExp(`^${escape(n)}('s)?\\b`, "i").test(s));
    const asked = kind === "question" || s.endsWith("?");
    if (aboutThem && !asked && HYP_VERB.test(s) && HYP_PROBLEM.test(s)) {
      found.add("hypothesis_as_statement");
    }
  }
  return [...found];
}

export interface PersonalisationFinding {
  code: PersonalisationCode;
  statementId: string;
  suggestion: string;
}

/** Findings for one persona or account statement: the patterns, and a line with no allowed input. */
export function personalisationFindings(
  statement: Statement,
  ctx: PersonalisationContext = {},
): PersonalisationFinding[] {
  const codes: PersonalisationCode[] = personalisationCodes(statement.text, statement.kind, ctx);
  if (!statement.inputs || statement.inputs.length === 0) codes.push("personalisation_no_input");
  return codes.map((code) => ({
    code,
    statementId: statement.id,
    suggestion: PERSONALISATION_SUGGESTIONS[code],
  }));
}
