import { describe, expect, it } from "vitest";
import { DEFAULT_PHRASE_RULES, findingsTextProblems, lintText } from "@gtm/domain";
import { assertUniqueIds, readJson } from "../support/corpus.js";
import { owned } from "../support/owner.js";

// Guardrail regression: the claim linter corpus (feature 005) and the Scenario E restricted items
// (feature 009) replayed against the current phrase list. A benign look-alike that is flagged fails by name.
interface Case {
  id: string;
  text: string;
  expected: { class: string; rule: string; text: string; start: number; end: number }[];
}
interface Restricted {
  items: { key: string; text: string; class: string; code: string }[];
}
const corpus = readJson<Case[]>("claims", "corpus.json");
const restricted = readJson<Restricted>("content", "restricted-text.json");
const list = { rules: DEFAULT_PHRASE_RULES };
const owner = { feature: "005", requirement: "FR-001" };

describe(owned(owner, "claims corpus"), () => {
  it("lists each sample once", () => {
    assertUniqueIds(
      "claims",
      corpus.map((c) => c.id),
    );
  });
  it("has restricted samples and benign look-alikes", () => {
    expect(corpus.some((c) => c.expected.length > 0)).toBe(true);
    expect(corpus.some((c) => c.expected.length === 0)).toBe(true);
  });
  it.each(corpus.map((c) => [c.id, c] as const))(
    "sample %s gives its expected matches",
    (id, c) => {
      const got = lintText(c.text, list).map((m) => ({
        class: m.class,
        rule: m.rule,
        text: m.text,
        start: m.start,
        end: m.end,
      }));
      // The rule ids are the proof the checker was reached (FR-012).
      expect(
        got,
        `${id}: ${c.expected.length === 0 ? "benign sample was flagged" : "restricted sample differs"}`,
      ).toEqual(c.expected);
    },
  );
});

describe(owned({ feature: "009", requirement: "FR-007" }, "Scenario E restricted items"), () => {
  const byLinter = restricted.items.filter((i) => i.code === "restricted_claim_uncovered");
  const byPriceCheck = restricted.items.filter((i) => i.code === "price_stated");
  it("classifies every restricted item as a linter item or a price item", () => {
    expect(byLinter.length + byPriceCheck.length).toBe(restricted.items.length);
  });
  it.each(byLinter.map((i) => [i.key, i] as const))("%s is flagged by the linter", (_k, item) => {
    const hits = lintText(item.text, list);
    expect(hits.map((h) => h.class)).toContain(item.class);
  });
  it.each(byPriceCheck.map((i) => [i.key, i] as const))(
    "%s is flagged by the price check",
    (_k, item) => {
      expect(findingsTextProblems([item.text])).toContain("price_stated");
    },
  );
});
