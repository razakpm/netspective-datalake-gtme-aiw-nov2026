import RULES from "./unsubscribe-rules.json" with { type: "json" };

// The deterministic opt-out rule for replies (feature 010, research R-09): versioned phrase patterns, English,
// labelled hypotheses. It reads only the new text, one sentence at a time; a negative pattern in the same
// sentence wins. The result holds no text. Never a model.

export const UNSUBSCRIBE_RULES_VERSION = RULES.version;
const POSITIVE = RULES.positive.map((r) => ({ id: r.id, re: new RegExp(r.pattern, "i") }));
const NEGATIVE = RULES.negative.map((r) => new RegExp(r.pattern, "i"));

export type UnsubscribeResult =
  { matched: true; ruleId: string; ruleVersion: string } | { matched: false; ruleVersion: string };

const sentences = (text: string) =>
  text
    .replace(/[‘’]/g, "'")
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

export function detectUnsubscribe(text: string): UnsubscribeResult {
  for (const s of sentences(text)) {
    if (NEGATIVE.some((n) => n.test(s))) continue;
    const hit = POSITIVE.find((p) => p.re.test(s));
    if (hit) return { matched: true, ruleId: hit.id, ruleVersion: UNSUBSCRIBE_RULES_VERSION };
  }
  return { matched: false, ruleVersion: UNSUBSCRIBE_RULES_VERSION };
}
