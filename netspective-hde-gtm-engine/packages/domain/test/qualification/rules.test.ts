import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  evaluateQualification,
  validateRuleContent,
  type EvalFact,
  type EvalFacts,
  type RuleVersion,
} from "../../src/qualification/rules.js";

// Task T033: the sales-qualified rules, every combination, per offer (spec FR-012 to FR-015, SC-004).
const v1: RuleVersion = {
  versionNo: 1,
  content: {
    offers: {
      "offer-1": {
        conditions: ["economic_buyer_named_confirmed", "funding_confirmed_in_session"],
      },
      "offer-6": {
        conditions: [
          "pilot_owner_named_confirmed",
          "economic_buyer_named_confirmed",
          "budget_owner_named_confirmed",
        ],
      },
    },
  },
};
const person = { name: "Pat Example", role: "Chief data officer" };
const fact = (over: Partial<EvalFact> = {}): EvalFact => ({
  status: "confirmed",
  value: person,
  source: "call",
  versionNo: 2,
  buyerStatement: true,
  ...over,
});
const funding = (over: Partial<EvalFact> = {}): EvalFact =>
  fact({ value: { category: "grant" }, ...over });
const result = (offer: string, facts: EvalFacts, rule = v1) =>
  evaluateQualification(offer, facts, rule);
const why = (offer: string, facts: EvalFacts, key: string) =>
  result(offer, facts).conditions.find((c) => c.key === key)?.why;

describe("Offer 1", () => {
  it.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ])("buyer %s and funding %s", (buyer, fund) => {
    const facts: EvalFacts = {};
    if (buyer) facts.economic_buyer = fact();
    if (fund) facts.funding_path = funding();
    const r = result("offer-1", facts);
    expect(r.sqlMet).toBe(buyer && fund);
    expect(r.never).toBe(false);
    expect(r.conditions.map((c) => c.met)).toEqual([buyer, fund]);
    for (const c of r.conditions) {
      expect(c.why === "met").toBe(c.met);
      expect(c.wouldMeet === null).toBe(c.met);
    }
  });
  it("names each unmet condition with what would meet it", () => {
    const r = result("offer-1", {});
    expect(r.conditions[0]).toMatchObject({
      key: "economic_buyer_named_confirmed",
      why: "missing",
    });
    expect(r.conditions[0]?.wouldMeet).toMatch(/economic buyer/i);
    expect(r.conditions[1]?.wouldMeet).toMatch(/workshop|call/i);
  });
  it("counts funding confirmed by email alone as not in session, and by a call or workshop as met", () => {
    const email = { economic_buyer: fact(), funding_path: funding({ source: "email" }) };
    expect(why("offer-1", email, "funding_confirmed_in_session")).toBe("not_in_session");
    expect(result("offer-1", email).sqlMet).toBe(false);
    for (const source of ["call", "workshop"] as const) {
      expect(
        result("offer-1", { economic_buyer: fact(), funding_path: funding({ source }) }).sqlMet,
      ).toBe(true);
    }
  });
  it("counts an economic buyer on public evidence alone as not from the buyer", () => {
    const facts = { economic_buyer: fact({ buyerStatement: false }), funding_path: funding() };
    expect(why("offer-1", facts, "economic_buyer_named_confirmed")).toBe("not_from_buyer");
    expect(result("offer-1", facts).sqlMet).toBe(false);
  });
  it("never counts a hypothesised or unknown fact, and says whether it is missing or unconfirmed", () => {
    expect(
      why(
        "offer-1",
        { economic_buyer: fact({ status: "hypothesised" }) },
        "economic_buyer_named_confirmed",
      ),
    ).toBe("unconfirmed");
    expect(
      why(
        "offer-1",
        { economic_buyer: fact({ status: "unknown", value: null }) },
        "economic_buyer_named_confirmed",
      ),
    ).toBe("missing");
    expect(
      why(
        "offer-1",
        { funding_path: funding({ status: "hypothesised" }) },
        "funding_confirmed_in_session",
      ),
    ).toBe("unconfirmed");
  });
  it("never counts a funding path of none", () => {
    const facts = {
      economic_buyer: fact(),
      funding_path: funding({ status: "none", value: null }),
    };
    expect(why("offer-1", facts, "funding_confirmed_in_session")).toBe("none_recorded");
    expect(result("offer-1", facts).sqlMet).toBe(false);
  });
  it("needs a name and role on a confirmed person", () => {
    const facts = { economic_buyer: fact({ value: null }), funding_path: funding() };
    expect(why("offer-1", facts, "economic_buyer_named_confirmed")).toBe("missing");
  });
});

describe("Offer 6", () => {
  const rows = ["owner", "economic_buyer", "budget_owner"] as const;
  it.each(Array.from({ length: 8 }, (_, n) => n))(
    "combination %i of owner, buyer, budget owner",
    (n) => {
      const facts: EvalFacts = {};
      const want = rows.map((_, i) => (n >> i) % 2 === 1);
      rows.forEach((row, i) => {
        if (want[i]) facts[row] = fact();
      });
      const r = result("offer-6", facts);
      expect(r.sqlMet).toBe(want.every(Boolean));
      expect(r.conditions.map((c) => c.key)).toEqual([
        "pilot_owner_named_confirmed",
        "economic_buyer_named_confirmed",
        "budget_owner_named_confirmed",
      ]);
      expect(r.conditions.map((c) => c.met)).toEqual(want);
    },
  );
  it("counts a hypothesised budget owner as unconfirmed, not met", () => {
    const facts = {
      owner: fact(),
      economic_buyer: fact(),
      budget_owner: fact({ status: "hypothesised" }),
    };
    expect(why("offer-6", facts, "budget_owner_named_confirmed")).toBe("unconfirmed");
    expect(result("offer-6", facts).sqlMet).toBe(false);
  });
});

describe("offers that are never sales-qualified", () => {
  const everything: EvalFacts = {
    owner: fact(),
    economic_buyer: fact(),
    budget_owner: fact(),
    funding_path: funding(),
  };
  it("returns never for Offer 5 whatever the data says, with the reason", () => {
    const r = result("offer-5", everything);
    expect(r).toMatchObject({ sqlMet: false, never: true, conditions: [] });
    expect(r.neverReason).toMatch(/download/i);
    expect(r.neverReason).toMatch(/first-party/i);
  });
  it("returns never for an offer with no entry", () => {
    const r = result("offer-3", everything);
    expect(r).toMatchObject({ sqlMet: false, never: true });
    expect(r.neverReason).toMatch(/no rule/i);
  });
  it("cannot be redefined by data: an Offer 5 entry in a rule still gives never", () => {
    const sneaky: RuleVersion = {
      versionNo: 2,
      content: { offers: { "offer-5": { conditions: ["economic_buyer_named_confirmed"] } } },
    };
    expect(evaluateQualification("offer-5", everything, sneaky)).toMatchObject({
      sqlMet: false,
      never: true,
    });
  });
});

describe("rule versions", () => {
  it("gives results that differ only as the versions differ", () => {
    const v2: RuleVersion = {
      versionNo: 2,
      content: { offers: { "offer-1": { conditions: ["economic_buyer_named_confirmed"] } } },
    };
    const facts = { economic_buyer: fact() };
    expect(evaluateQualification("offer-1", facts, v1)).toMatchObject({
      sqlMet: false,
      ruleVersionNo: 1,
    });
    expect(evaluateQualification("offer-1", facts, v2)).toMatchObject({
      sqlMet: true,
      ruleVersionNo: 2,
    });
  });
});

describe("validateRuleContent", () => {
  it("accepts the baseline", () => {
    expect(validateRuleContent(v1.content)).toEqual({ ok: true, codes: [] });
  });
  it("refuses an unknown condition, an Offer 5 entry and an empty list", () => {
    expect(
      validateRuleContent({ offers: { "offer-1": { conditions: ["a_title_is_senior"] } } }).codes,
    ).toContain("rule_unknown_condition");
    expect(
      validateRuleContent({
        offers: { "offer-5": { conditions: ["economic_buyer_named_confirmed"] } },
      }).codes,
    ).toContain("rule_offer_never");
    expect(validateRuleContent({ offers: { "offer-1": { conditions: [] } } }).codes).toContain(
      "rule_empty_conditions",
    );
  });
  it("refuses a shape that is not the rule content", () => {
    for (const bad of [null, "x", { offers: [] }, { offers: { "offer-1": {} } }, { extra: 1 }]) {
      expect(validateRuleContent(bad).ok).toBe(false);
    }
  });
});

describe("the synthetic organisations (spec User Story 2, scenario 7)", () => {
  const orgs = JSON.parse(
    readFileSync(
      new URL("../../../../tests/fixtures/qualification/evaluation-cases.json", import.meta.url),
      "utf8",
    ),
  ) as Record<string, { offer: string; facts: EvalFacts; sqlMet: boolean }>;
  it.each(Object.entries(orgs).filter(([name]) => !name.startsWith("_")))("%s", (_name, c) => {
    expect(evaluateQualification(c.offer, c.facts, v1).sqlMet).toBe(c.sqlMet);
  });
});
