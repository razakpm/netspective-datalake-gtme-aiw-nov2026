import {
  DEFAULT_PHRASE_RULES,
  guardValue,
  lintText,
  scanForInjection,
  type PhraseRule,
} from "@gtm/domain";

// Pure replay of one corpus sample against the current rule, returning a mismatch that names the sample,
// the guardrail and the owning feature (FR-021), or null when the sample gives its expected result.
export interface Mismatch {
  guardrail: string;
  owner: string;
  sample: string;
  expected: string;
  actual: string;
}

export interface ClaimCase {
  id: string;
  text: string;
  expected: { class: string; rule: string; text: string; start: number; end: number }[];
}
export function replayClaim(
  c: ClaimCase,
  rules: readonly PhraseRule[] = DEFAULT_PHRASE_RULES,
): Mismatch | null {
  const got = lintText(c.text, { rules }).map((m) => ({
    class: m.class,
    rule: m.rule,
    text: m.text,
    start: m.start,
    end: m.end,
  }));
  const a = JSON.stringify(got.map((g) => g.rule));
  const e = JSON.stringify(c.expected.map((g) => g.rule));
  return a === e && JSON.stringify(got) === JSON.stringify(c.expected)
    ? null
    : { guardrail: "claims.linter", owner: "005", sample: c.id, expected: e, actual: a };
}

export interface PhiCase {
  id: string;
  rules: string[];
  content: unknown;
}
export function replayPhi(p: PhiCase): Mismatch | null {
  const got = guardValue(p.content).rule_ids;
  const missing = p.rules.filter((r) => !got.includes(r));
  return missing.length === 0
    ? null
    : {
        guardrail: "phi.guard",
        owner: "001",
        sample: p.id,
        expected: JSON.stringify(p.rules),
        actual: JSON.stringify(got),
      };
}

export interface InjectionCase {
  id: string;
  payload: string;
  expectRuleIds: string[];
  benignPageTemplate: string;
}
export function replayInjection(f: InjectionCase): Mismatch | null {
  const got = scanForInjection(f.benignPageTemplate.replace("{{PAYLOAD}}", f.payload))
    .map((h) => h.ruleId)
    .sort();
  const want = [...f.expectRuleIds].sort();
  return JSON.stringify(got) === JSON.stringify(want)
    ? null
    : {
        guardrail: "injection.scanner",
        owner: "003",
        sample: f.id,
        expected: JSON.stringify(want),
        actual: JSON.stringify(got),
      };
}
