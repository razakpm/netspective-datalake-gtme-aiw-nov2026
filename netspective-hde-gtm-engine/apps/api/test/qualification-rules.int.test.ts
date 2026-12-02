import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildQualificationHarness } from "../test-support/qualification-harness.js";

// Feature 008 task T034 (quickstart V7 to V12; spec FR-012 to FR-015, SC-004).
async function problem(fn: () => unknown) {
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return { status: error.status, codes: error.codes ?? [], detail: error.message };
  }
  throw new Error("expected a refusal");
}
const why = (d: { evaluation: { conditions: { key: string; why: string }[] } }, key: string) =>
  d.evaluation.conditions.find((c) => c.key === key)?.why;

describe("Offer 1 (V7, V8)", () => {
  it.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ])("buyer %s, funding %s", async (buyer, funding) => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    if (buyer) h.confirmPerson(q.id, "economic_buyer");
    if (funding) h.confirmFunding(q.id);
    const d = h.detail(q.id);
    expect(d.evaluation.sqlMet).toBe(buyer && funding);
    expect(d.sqlMet).toBe(buyer && funding);
    expect(d.evaluation.conditions.map((c) => c.met)).toEqual([buyer, funding]);
    for (const c of d.evaluation.conditions) expect(c.wouldMeet === null).toBe(c.met);
  });
  it("counts funding confirmed by email as unmet and by a call as met", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    h.confirmPerson(q.id, "economic_buyer");
    h.confirmFunding(q.id, { source: "email" });
    let d = h.detail(q.id);
    expect(why(d, "funding_confirmed_in_session")).toBe("not_in_session");
    expect(d.evaluation.sqlMet).toBe(false);
    h.confirmFunding(q.id, { source: "call" });
    d = h.detail(q.id);
    expect(why(d, "funding_confirmed_in_session")).toBe("met");
    expect(d.evaluation.sqlMet).toBe(true);
  });
  it("counts a hypothesised buyer as unconfirmed, not met", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const buyer = h.fact(q.id, "economic_buyer");
    const evidence = h.publicNote(q.id);
    h.facts.record(h.lead(), buyer.id, {
      status: "hypothesised",
      value: h.PERSON,
      basis: "Listed on a public page",
      evidenceIds: [evidence.id],
      lockNo: buyer.lockNo,
    });
    expect(why(h.detail(q.id), "economic_buyer_named_confirmed")).toBe("unconfirmed");
  });
});

describe("Offer 6 (V9)", () => {
  it.each(Array.from({ length: 8 }, (_, n) => n))(
    "combination %i of owner, buyer, budget owner",
    async (n) => {
      const h = buildQualificationHarness();
      const q = await h.open(6);
      const rows = ["owner", "economic_buyer", "budget_owner"] as const;
      const want = rows.map((_, i) => (n >> i) % 2 === 1);
      rows.forEach((row, i) => {
        if (want[i]) h.confirmPerson(q.id, row);
      });
      const d = h.detail(q.id);
      expect(d.evaluation.sqlMet).toBe(want.every(Boolean));
      expect(d.evaluation.conditions.map((c) => c.met)).toEqual(want);
    },
  );
  it("shows a hypothesised budget owner as unconfirmed", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(6);
    h.confirmPerson(q.id, "owner");
    h.confirmPerson(q.id, "economic_buyer");
    const budget = h.fact(q.id, "budget_owner");
    const evidence = h.publicNote(q.id);
    h.facts.record(h.lead(), budget.id, {
      status: "hypothesised",
      value: h.PERSON,
      basis: "Named on a public page",
      evidenceIds: [evidence.id],
      lockNo: budget.lockNo,
    });
    const d = h.detail(q.id);
    expect(why(d, "budget_owner_named_confirmed")).toBe("unconfirmed");
    expect(d.evaluation.sqlMet).toBe(false);
    expect(d.fundingPath.budgetOwner.status).toBe("hypothesised");
  });
});

describe("Offer 5 and offers with no rule (V10)", () => {
  it("answers never, with the reason, for Offer 5 and for an offer with no entry", () => {
    const h = buildQualificationHarness();
    const five = h.rules.answerForOffer(h.operator(), { offerId: "offer-5" });
    expect(five).toMatchObject({ never: true, sqlMet: false });
    expect(five.reason).toMatch(/first-party/i);
    const three = h.rules.answerForOffer(h.operator(), { offerId: "offer-3" });
    expect(three).toMatchObject({ never: true });
    const one = h.rules.answerForOffer(h.operator(), { offerId: "offer-1" });
    expect(one).toMatchObject({
      never: false,
      conditions: ["economic_buyer_named_confirmed", "funding_confirmed_in_session"],
    });
    return problem(() => h.rules.answerForOffer(h.operator(), { offerId: "nope" })).then((r) =>
      expect(r.status).toBe(404),
    );
  });
});

describe("two rule versions (V11)", () => {
  const baseline = {
    offers: {
      "offer-1": { conditions: ["economic_buyer_named_confirmed"] },
      "offer-6": {
        conditions: [
          "pilot_owner_named_confirmed",
          "economic_buyer_named_confirmed",
          "budget_owner_named_confirmed",
        ],
      },
    },
  };
  it("is proposed by the lead, refused for the proposer, approved by an administrator, and applies to new evaluations only", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    h.confirmPerson(q.id, "economic_buyer");
    const before = h.detail(q.id);
    expect(before.evaluation).toMatchObject({ ruleVersionNo: 1, sqlMet: false });
    const proposed = h.rules.propose(h.lead(), {
      content: baseline,
      rationale: "Offer 1 needs only the buyer",
    });
    expect(proposed).toMatchObject({ versionNo: 2, status: "proposed" });
    expect((await problem(() => h.rules.approve(h.lead(), proposed.id))).status).toBe(403);
    // The proposer holding the approve right is still refused.
    const self = h.rules.propose(h.admin(), {
      content: baseline,
      rationale: "Same content, proposed again",
    });
    expect((await problem(() => h.rules.approve(h.admin(), self.id))).codes).toContain(
      "own_proposal",
    );
    expect(h.rules.approve(h.admin(), proposed.id)).toMatchObject({
      status: "approved",
      approvedBy: "admin-1",
    });
    expect((await problem(() => h.rules.approve(h.admin2(), proposed.id))).codes).toContain(
      "already_approved",
    );
    // A read after a newer version appends a fresh evaluation first; the old one is kept as it was.
    const after = h.detail(q.id);
    expect(after.evaluation).toMatchObject({ ruleVersionNo: 2, sqlMet: true });
    expect(after.notices).toContain("rule_version_changed");
    const stored = h.db.raw
      .prepare(
        "SELECT rule_version_no, sql_met, trigger FROM qualification_evaluation WHERE qualification_id = ? ORDER BY rowid",
      )
      .all(q.id) as { rule_version_no: number; sql_met: number; trigger: string }[];
    expect(stored.at(0)).toMatchObject({ rule_version_no: 1, sql_met: 0 });
    expect(stored.at(-1)).toMatchObject({ rule_version_no: 2, sql_met: 1, trigger: "rule_change" });
  });
  it("refuses an Offer 5 entry, an unknown condition and a thin rationale on proposal", async () => {
    const h = buildQualificationHarness();
    const ok = "A reasonable rationale";
    expect(
      (
        await problem(() =>
          h.rules.propose(h.lead(), {
            content: { offers: { "offer-5": { conditions: ["economic_buyer_named_confirmed"] } } },
            rationale: ok,
          }),
        )
      ).codes,
    ).toContain("rule_offer_never");
    expect(
      (
        await problem(() =>
          h.rules.propose(h.lead(), {
            content: { offers: { "offer-1": { conditions: ["a_title_is_senior"] } } },
            rationale: ok,
          }),
        )
      ).codes,
    ).toContain("rule_unknown_condition");
    expect(
      (await problem(() => h.rules.propose(h.lead(), { content: baseline, rationale: "short" })))
        .status,
    ).toBe(400);
  });
  it("needs the manage and approve rights, and audits every proposal, approval and refusal", async () => {
    const h = buildQualificationHarness();
    expect(
      (
        await problem(() =>
          h.rules.propose(h.operator(), { content: baseline, rationale: "A reasonable rationale" }),
        )
      ).status,
    ).toBe(403);
    const p = h.rules.propose(h.lead(), { content: baseline, rationale: "A reasonable rationale" });
    await problem(() => h.rules.approve(h.lead(), p.id));
    h.rules.approve(h.admin(), p.id);
    expect(h.auditActions("qualification.rules.%").map((a) => `${a.action}:${a.outcome}`)).toEqual([
      "qualification.rules.propose.refused:denied",
      "qualification.rules.propose:success",
      "qualification.rules.approve.refused:denied",
      "qualification.rules.approve:success",
    ]);
  });
});

describe("the stored evaluation and events (V12, V29)", () => {
  it("stores an evaluation with every fact change, naming the rule version, the facts and the conditions", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    h.confirmPerson(q.id, "economic_buyer");
    const rows = h.db.raw
      .prepare("SELECT * FROM qualification_evaluation WHERE qualification_id = ? ORDER BY rowid")
      .all(q.id) as Record<string, unknown>[];
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      rule_version_no: 1,
      trigger: "fact_change",
      offer_key: "offer-1",
    });
    const read = JSON.parse(rows[1]!["facts_read_json"] as string) as {
      dimension: string;
      versionNo: number;
    }[];
    expect(read.find((f) => f.dimension === "economic_buyer")?.versionNo).toBe(2);
    expect(JSON.parse(rows[1]!["conditions_json"] as string)).toHaveLength(2);
  });
  it("publishes qualification.updated with the result and nothing else", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    h.confirmPerson(q.id, "economic_buyer");
    h.confirmFunding(q.id);
    const events = h.outbox("qualification.updated");
    expect(events.at(-1)?.payload).toEqual({
      qualification_id: q.id,
      offer_id: "offer-1",
      sql_met: true,
      outcome: null,
      rule_version_no: 1,
    });
  });
});
