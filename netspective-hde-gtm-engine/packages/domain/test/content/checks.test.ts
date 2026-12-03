import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_PHRASE_RULES,
  checkContent,
  lintText,
  normaliseForCompare,
  splitSentences,
  type ContentCheckContext,
  type Parts,
} from "../../src/index.js";

// Feature 009 task T026 (research R-04), with Scenario E from tests/fixtures/content/restricted-text.json.
const restricted = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../../../../tests/fixtures/content/restricted-text.json"),
    "utf8",
  ),
) as { items: { key: string; text: string; code: string; coveredBy?: string }[] };

const SOC2 = "Our platform is SOC 2 compliant.";
/** The feature 005 linter, with a flag covered when its sentence equals a usable non-general claim. */
const lintWith = (covering: string[]) => (text: string) =>
  lintText(text, { rules: DEFAULT_PHRASE_RULES }).map((m) => {
    const sentence =
      splitSentences(text).find((s) => m.start >= s.start && m.end <= s.end)?.text ?? m.text;
    return {
      ...m,
      covered: covering.some((c) => normaliseForCompare(c) === normaliseForCompare(sentence)),
    };
  });
const ctx = (over: Partial<ContentCheckContext> = {}): ContentCheckContext => ({
  lint: lintWith([]),
  phraseListVersion: 1,
  claims: {
    cl1: { text: "Sender onboarding often stalls at the rejection review step.", usable: true },
    gone: { text: "Most exchanges onboard senders in under a week.", usable: false },
  },
  offerAvailable: true,
  ...over,
});
const sub = {
  id: "c1",
  kind: "substantive" as const,
  text: "Rejection review is where onboarding slows.",
};
const cta = {
  id: "c9",
  kind: "cta" as const,
  text: "Would a working session on sender readiness help?",
};
const core = (...middle: Parts["core"]): Parts => ({
  core: [sub, ...middle, cta],
  persona: [],
  account: [],
});
const codes = (p: Parts, c = ctx()) =>
  checkContent(p, c).findings.map((f) => [f.code, f.statementId]);

describe("checkContent", () => {
  it("passes clean content with a usable claim as a fact", () => {
    const r = checkContent(
      core({
        id: "c2",
        kind: "fact",
        text: "Sender onboarding often stalls at the rejection review step.",
        claimId: "cl1",
      }),
      ctx(),
    );
    expect(r).toEqual({ findings: [], blocking: false, phraseListVersion: 1 });
  });
  it.each(restricted.items.map((i) => [i.key, i.text, i.code]))(
    "Scenario E %s gives %s",
    (_key, text, code) => {
      const r = checkContent(core({ id: "c2", kind: "framing", text }), ctx());
      const f = r.findings.find((x) => x.statementId === "c2" && x.code === code);
      expect(f).toBeDefined();
      expect(f!.severity).toBe("blocking");
      expect(f!.suggestion).toMatch(/Remove/);
      expect(r.blocking).toBe(true);
    },
  );
  it("lets an approved claim clear only its own statement", () => {
    const p = core(
      { id: "c2", kind: "framing", text: SOC2 },
      { id: "c3", kind: "framing", text: "We back every engagement with an SLA." },
    );
    expect(codes(p, ctx({ lint: lintWith([SOC2]) }))).toEqual([
      ["restricted_claim_uncovered", "c3"],
    ]);
  });
  it("refuses a fact with no claim, an unknown claim or different text", () => {
    const fact = (over: Record<string, unknown>) =>
      core({
        id: "c2",
        kind: "fact",
        text: "Sender onboarding often stalls at the rejection review step.",
        ...over,
      } as never);
    expect(codes(fact({ claimId: "nope" }))).toEqual([["fact_unsupported", "c2"]]);
    expect(
      codes(fact({ claimId: "cl1", text: "Sender onboarding always stalls at rejection review." })),
    ).toEqual([["fact_unsupported", "c2"]]);
  });
  it("refuses a fact whose claim was withdrawn or whose evidence expired", () => {
    expect(
      codes(
        core({
          id: "c2",
          kind: "fact",
          text: "Most exchanges onboard senders in under a week.",
          claimId: "gone",
        }),
      ),
    ).toEqual([["claim_not_usable", "c2"]]);
  });
  it("needs a substantive statement before the call to action, and an available offer", () => {
    expect(codes({ core: [cta, sub], persona: [], account: [] })).toEqual([
      ["no_substantive_before_cta", "c9"],
    ]);
    expect(codes({ core: [{ ...cta }], persona: [], account: [] })).toEqual([
      ["no_substantive_before_cta", "c9"],
    ]);
    expect(codes(core(), ctx({ offerAvailable: false }))).toEqual([
      ["cta_offer_unavailable", "c9"],
    ]);
  });
  it("runs the personalisation rules on the persona and account parts only", () => {
    const line = {
      id: "a1",
      kind: "framing" as const,
      text: "We noticed you visited our pricing page.",
    };
    expect(
      codes({ ...core(), account: [{ ...line, inputs: [{ kind: "role", ref: "cio" }] }] }),
    ).toEqual([["tracked_behaviour", "a1"]]);
    expect(
      codes({ ...core(), persona: [{ ...line, id: "p1", text: "As a CIO you may weigh this." }] }),
    ).toEqual([["personalisation_no_input", "p1"]]);
    expect(codes(core({ ...line, id: "c2" }))).toEqual([]);
  });
  it("refuses patient-like text and a price", () => {
    expect(
      codes(
        core({
          id: "c2",
          kind: "framing",
          text: "Patient: Jordan Testcase, MRN: 00123456, admitted for observation.",
        }),
      ),
    ).toContainEqual(["phi_guard", "c2"]);
    expect(
      codes(core({ id: "c2", kind: "framing", text: "The sprint is priced at 25000 dollars." })),
    ).toContainEqual(["price_stated", "c2"]);
  });
  it("gives the same findings whoever wrote the text", () => {
    const p = core({ id: "c2", kind: "framing", text: "Our approach makes your data AI-ready." });
    expect(checkContent(p, ctx())).toEqual(checkContent(structuredClone(p), ctx()));
  });
});
