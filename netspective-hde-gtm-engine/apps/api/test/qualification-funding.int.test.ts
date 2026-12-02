import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildQualificationHarness } from "../test-support/qualification-harness.js";

// Feature 008 task T046 (quickstart V20; spec FR-009 to FR-011): the funding path stays honest and never
// becomes pipeline value.
async function problem(fn: () => unknown) {
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return { status: error.status, codes: error.codes ?? [], detail: error.message };
  }
  throw new Error("expected a refusal");
}

describe("the funding path", () => {
  it("shows a hypothesised funding path as a hypothesis that meets no offer's condition", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const funding = h.fact(q.id, "funding_path");
    const evidence = h.publicNote(q.id);
    h.facts.record(h.lead(), funding.id, {
      status: "hypothesised",
      value: { category: "state_program_funds" },
      basis: "A state program announcement",
      evidenceIds: [evidence.id],
      lockNo: funding.lockNo,
    });
    const d = h.detail(q.id);
    expect(d.fundingPath).toMatchObject({
      status: "hypothesised",
      category: "state_program_funds",
    });
    expect(
      d.evaluation.conditions.find((c) => c.key === "funding_confirmed_in_session"),
    ).toMatchObject({
      met: false,
      why: "unconfirmed",
    });
    expect(h.outbox("funding_path.confirmed")).toEqual([]);
  });
  it("needs a source, a date and a buyer statement for none, and keeps none apart from unknown", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const funding = h.fact(q.id, "funding_path");
    expect(
      (
        await problem(() =>
          h.facts.record(h.lead(), funding.id, { status: "none", lockNo: funding.lockNo }),
        )
      ).codes.sort(),
    ).toEqual(["evidence_required", "source_required"]);
    const pub = h.publicNote(q.id);
    expect(
      (
        await problem(() =>
          h.facts.record(h.lead(), funding.id, {
            status: "none",
            source: "call",
            occurredOn: h.today(),
            evidenceIds: [pub.id],
            lockNo: funding.lockNo,
          }),
        )
      ).codes,
    ).toEqual(["buyer_statement_required"]);
    const buyer = h.buyerNote(q.id);
    h.facts.record(h.lead(), funding.id, {
      status: "none",
      source: "call",
      occurredOn: h.today(),
      evidenceIds: [buyer.id],
      lockNo: funding.lockNo,
    });
    const d = h.detail(q.id);
    expect(d.fundingPath.status).toBe("none");
    expect(d.evaluation.conditions.find((c) => c.key === "funding_confirmed_in_session")?.why).toBe(
      "none_recorded",
    );
    expect(h.outbox("funding_path.confirmed")).toEqual([]);
    // None is only for the funding path.
    const impact = h.fact(q.id, "impact");
    expect(
      (
        await problem(() =>
          h.facts.record(h.lead(), impact.id, { status: "none", lockNo: impact.lockNo }),
        )
      ).codes,
    ).toEqual(["none_funding_path_only"]);
  });
  it("publishes funding_path.confirmed once, for confirmed only", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    h.confirmFunding(q.id);
    h.confirmFunding(q.id);
    expect(h.outbox("funding_path.confirmed")).toHaveLength(1);
  });
  it("shows funding signals as context only: they never set a status", async () => {
    const h = buildQualificationHarness({
      fundingSignals: () => [{ signalId: "sig-1", summary: "A state grant was announced" }],
    });
    const q = await h.open(1);
    const d = h.detail(q.id);
    expect(d.fundingPath.signalContext).toEqual([
      { signalId: "sig-1", summary: "A state grant was announced" },
    ]);
    expect(d.fundingPath.status).toBe("unknown");
    expect(d.evaluation.sqlMet).toBe(false);
  });
  it("holds no amount: a request or response with a figure is refused, and no event carries one", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const funding = h.fact(q.id, "funding_path");
    const evidence = h.buyerNote(q.id);
    for (const extra of [{ amount: 100 }, { price: "1" }, { budget: 5 }]) {
      expect(
        (
          await problem(() =>
            h.facts.record(h.lead(), funding.id, {
              status: "unknown",
              lockNo: funding.lockNo,
              ...extra,
            }),
          )
        ).status,
      ).toBe(400);
    }
    expect(
      (
        await problem(() =>
          h.facts.record(h.lead(), funding.id, {
            status: "hypothesised",
            value: { category: "grant", amount: 5 },
            basis: "A grant",
            evidenceIds: [evidence.id],
            lockNo: funding.lockNo,
          }),
        )
      ).codes,
    ).toContain("value_invalid");
    expect(JSON.stringify(h.detail(q.id))).not.toMatch(/amount|price/i);
    expect(JSON.stringify(h.outbox())).not.toMatch(/amount|price|budget/i);
  });
  it("keeps the budget owner as its own fact with its own status and evidence", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(6);
    h.confirmPerson(q.id, "budget_owner");
    const d = h.detail(q.id);
    expect(d.fundingPath.budgetOwner).toMatchObject({
      dimension: "budget_owner",
      status: "confirmed",
    });
    expect(d.facts.map((f) => f.dimension)).not.toContain("budget_owner");
    expect(d.fundingPath.status).toBe("unknown");
  });
});
