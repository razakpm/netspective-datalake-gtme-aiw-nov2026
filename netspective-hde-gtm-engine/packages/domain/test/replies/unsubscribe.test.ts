import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectUnsubscribe, UNSUBSCRIBE_RULES_VERSION } from "../../src/index.js";

// Feature 010 task T029 (research R-09, spec SC-004) over the opt-out corpus.
const corpus = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../../../../tests/fixtures/replies/unsubscribe-corpus.json"),
    "utf8",
  ),
) as { positive: string[]; negative: string[] };

describe("the opt-out rule", () => {
  it("has a corpus of at least 40 positive and 30 negative lines", () => {
    expect(corpus.positive.length).toBeGreaterThanOrEqual(40);
    expect(corpus.negative.length).toBeGreaterThanOrEqual(30);
  });
  it.each(corpus.positive.map((t) => [t]))("matches %j", (text) => {
    const r = detectUnsubscribe(text);
    expect(r.matched).toBe(true);
    if (r.matched) expect(r.ruleId).toMatch(/^[a-z-]+$/);
    expect(r.ruleVersion).toBe(UNSUBSCRIBE_RULES_VERSION);
  });
  it.each(corpus.negative.map((t) => [t]))("does not match %j", (text) => {
    expect(detectUnsubscribe(text).matched).toBe(false);
  });
  it("ignores case and punctuation, and holds no text", () => {
    expect(detectUnsubscribe("PLEASE, REMOVE ME!!!").matched).toBe(true);
    expect(JSON.stringify(detectUnsubscribe("Please remove me."))).not.toContain("remove me");
    expect(UNSUBSCRIBE_RULES_VERSION).toBe("unsubscribe-rules-1");
  });
});
