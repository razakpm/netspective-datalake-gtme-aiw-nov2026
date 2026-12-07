import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildPipelineHarness, type PipelineHarness } from "../test-support/pipeline-harness.js";

// Feature 012 task T019 (quickstart V3 to V7): manual moves, closing with an outcome, the buyer-confirmed value and
// the refusals, all audited. AI and system actors can never move, close or record a value.
async function problem(fn: () => unknown) {
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return { status: error.status, codes: error.codes ?? [] };
  }
  throw new Error("expected a refusal");
}
const open = (h: PipelineHarness, key = "move-account") => {
  const a = h.account(key);
  const o = h.stack.pipeline.open(h.operator(), { accountId: a.id, reasonCode: "new_interest" });
  return { a, o };
};
const move = (h: PipelineHarness, id: string, body: Record<string, unknown>, who = h.operator()) =>
  h.stack.pipeline.move(who, id, body);

describe("manual moves", () => {
  it("moves forward and backward with a reason, keeping every step in the history", () => {
    const h = buildPipelineHarness();
    const { o } = open(h);
    const forward = move(h, o.id, { to: "scoping", reasonCode: "progress" });
    expect(forward.stage).toBe("scoping");
    const proposal = move(h, o.id, {
      to: "proposal",
      reasonCode: "buyer_confirmed",
      notes: "Buyer asked for a written scope.",
    });
    expect(proposal.stage).toBe("proposal");
    const back = move(h, o.id, { to: "engaged", reasonCode: "buyer_regressed" });
    expect(back.stage).toBe("engaged");
    expect(back.history.map((e) => [e.toStage, e.mode, e.actorType])).toEqual([
      ["target_identified", "manual", "human"],
      ["scoping", "manual", "human"],
      ["proposal", "manual", "human"],
      ["engaged", "manual", "human"],
    ]);
    expect(h.outbox("proposal.sent")).toHaveLength(1);
    expect(
      h.outbox("opportunity.stage_changed").map((e) => (e as Record<string, unknown>)["to_stage"]),
    ).toEqual(["scoping", "proposal", "engaged"]);
  });
  it("V3: refuses qualified while the SQL rule is unmet, with a stable code", async () => {
    const h = buildPipelineHarness();
    const { o } = open(h);
    const r = await problem(() => move(h, o.id, { to: "qualified", reasonCode: "progress" }));
    expect(r).toEqual({ status: 422, codes: ["sql_not_met"] });
    expect(
      h.rows("SELECT id FROM audit_event WHERE action = 'opportunity.stage.refused'").length,
    ).toBe(1);
  });
  it("V4: closing needs a reason from the list, then closes, records the outcome and publishes both events", async () => {
    const h = buildPipelineHarness();
    const { o } = open(h);
    expect(await problem(() => move(h, o.id, { to: "lost", reasonCode: "" }))).toMatchObject({
      status: 422,
    });
    expect(
      (await problem(() => move(h, o.id, { to: "lost", reasonCode: "progress" }))).codes,
    ).toEqual(["reason_invalid"]);
    const closed = move(h, o.id, {
      to: "lost",
      reasonCode: "no_budget",
      outcome: { offerKey: "offer-1", notes: "No budget this year." },
    });
    expect(closed).toMatchObject({ stage: "lost", state: "closed", offerKey: "offer-1" });
    expect(closed.outcomes).toEqual([
      expect.objectContaining({
        result: "lost",
        reasonCode: "no_budget",
        offerKey: "offer-1",
        hypotheses: [],
      }),
    ]);
    expect(h.outbox("outcome.recorded")).toEqual([
      expect.objectContaining({ result: "lost", reason_code: "no_budget" }),
    ]);
    expect(
      (await problem(() => move(h, o.id, { to: "scoping", reasonCode: "progress" }))).codes,
    ).toEqual(["opportunity_closed"]);
  });
  it("won needs proposal; deferred may carry a revisit date and sends nothing", async () => {
    const h = buildPipelineHarness();
    const { o } = open(h, "won-account");
    expect(
      (await problem(() => move(h, o.id, { to: "won", reasonCode: "scope_agreed" }))).codes,
    ).toEqual(["proposal_required"]);
    move(h, o.id, { to: "proposal", reasonCode: "buyer_confirmed" });
    expect(move(h, o.id, { to: "won", reasonCode: "scope_agreed" })).toMatchObject({
      stage: "won",
      state: "closed",
    });
    const other = open(h, "deferred-account");
    const d = move(h, other.o.id, {
      to: "deferred",
      reasonCode: "no_economic_buyer",
      outcome: { revisitOn: "2027-03-01" },
    });
    expect(d.outcomes[0]).toMatchObject({ result: "deferred", revisitOn: "2027-03-01" });
    expect(
      (
        await problem(() =>
          move(h, open(h, "x1").o.id, {
            to: "lost",
            reasonCode: "timing",
            outcome: { revisitOn: "2027-03-01" },
          }),
        )
      ).codes,
    ).toEqual(["revisit_not_allowed"]);
    expect(h.outbox("message.sent")).toEqual([]);
  });
  it("refuses unknown or foreign hypotheses and an outcome on a non-closing move", async () => {
    const h = buildPipelineHarness();
    const { o } = open(h);
    expect(
      (
        await problem(() =>
          move(h, o.id, {
            to: "lost",
            reasonCode: "timing",
            outcome: { hypotheses: [{ hypothesisId: "nope", verdict: "rejected" }] },
          }),
        )
      ).codes,
    ).toEqual(["hypothesis_not_found"]);
    expect(
      (
        await problem(() =>
          move(h, o.id, { to: "scoping", reasonCode: "progress", outcome: { notes: "x" } }),
        )
      ).codes,
    ).toEqual(["outcome_not_allowed"]);
  });
  it("refuses notes that look like patient data or claim 'AI-ready'", async () => {
    const h = buildPipelineHarness();
    const { o } = open(h);
    expect(
      (
        await problem(() =>
          move(h, o.id, {
            to: "scoping",
            reasonCode: "progress",
            notes: "Patient: Jordan Testcase, MRN: 00123456, admitted.",
          }),
        )
      ).codes,
    ).toEqual(["phi_guard"]);
    expect(
      (
        await problem(() =>
          move(h, o.id, {
            to: "scoping",
            reasonCode: "progress",
            notes: "It will make your data AI-ready.",
          }),
        )
      ).codes,
    ).toEqual(["restricted_phrase"]);
    expect(
      h.one<{ stage: string }>("SELECT stage FROM opportunity WHERE id = ?", o.id)?.stage,
    ).toBe("target_identified");
  });
});

describe("the commercial value", () => {
  it("V5: no response, export or event ever holds a forecast, weighted value or probability, and a value needs buyer-confirmed evidence", async () => {
    const h = buildPipelineHarness();
    const { a, o } = open(h);
    const detail = h.stack.reader.get(h.lead(), o.id);
    const csv = h.stack.reader.list(h.lead(), { format: "csv" });
    const text =
      JSON.stringify(detail) +
      JSON.stringify(csv) +
      JSON.stringify(h.outbox("opportunity.created"));
    expect(text).not.toMatch(/forecast|weighted|probability|dealValue|deal_value/i);
    const unconfirmed = h.signal(a.id);
    expect(
      (
        await problem(() =>
          h.stack.pipeline.recordValue(h.lead(), o.id, {
            amountMinor: 5_000_000,
            currency: "USD",
            evidence: { kind: "buyer_statement", id: unconfirmed },
          }),
        )
      ).codes,
    ).toEqual(["evidence_not_buyer_confirmed"]);
    expect(
      (
        await problem(() =>
          h.stack.pipeline.recordValue(h.lead(), o.id, {
            amountMinor: 5,
            currency: "USD",
            evidence: { kind: "buyer_statement", id: "missing" },
          }),
        )
      ).codes,
    ).toEqual(["evidence_not_found"]);
    expect(h.count("opportunity_value")).toBe(0);
  });
  it("V6: the Sales and service lead records a version; it is hidden from an operator in JSON and CSV and shown to the executive", () => {
    const h = buildPipelineHarness();
    const { a, o } = open(h);
    const signal = h.buyerConfirm(a.id);
    const v1 = h.stack.pipeline.recordValue(h.lead(), o.id, {
      amountMinor: 4_000_000,
      currency: "USD",
      evidence: { kind: "buyer_statement", id: signal },
    });
    h.advance(1000);
    const v2 = h.stack.pipeline.recordValue(h.lead(), o.id, {
      amountMinor: 4_500_000,
      currency: "USD",
      evidence: { kind: "buyer_statement", id: signal },
    });
    expect(v2.id).not.toBe(v1.id);
    expect(h.count("opportunity_value")).toBe(2);
    expect(h.stack.reader.get(h.lead(), o.id).value).toMatchObject({
      amountMinor: 4_500_000,
      currency: "USD",
    });
    const asOperator = h.stack.reader.get(h.operator(), o.id);
    expect("value" in asOperator).toBe(false);
    expect(JSON.stringify(asOperator)).not.toContain("4500000");
    const execDetail = h.stack.reader.get(h.reader(), o.id);
    expect(execDetail.value).toMatchObject({ amountMinor: 4_500_000 });
    const operatorCsv = h.stack.reader.list(h.operator(), { format: "csv" }) as { csv: string };
    expect(operatorCsv.csv).not.toContain("valueAmountMinor");
    expect(operatorCsv.csv).not.toContain("4500000");
    const leadCsv = h.stack.reader.list(h.lead(), { format: "csv" }) as { csv: string };
    expect(leadCsv.csv).toContain("valueAmountMinor");
    expect(leadCsv.csv).toContain("4500000");
    // the audit record names evidence and currency, never the amount
    const audit = h.rows<{ after_summary: string }>(
      "SELECT after_summary FROM audit_event WHERE action = 'opportunity.value.record'",
    );
    expect(audit).toHaveLength(2);
    expect(JSON.stringify(audit)).not.toContain("4500000");
    expect(JSON.stringify(h.rows("SELECT payload FROM outbox_event"))).not.toContain("4500000");
  });
  it("lets only the Sales and service lead and administrator record, and refuses an operator", async () => {
    const h = buildPipelineHarness();
    const { a, o } = open(h);
    const signal = h.buyerConfirm(a.id);
    const body = {
      amountMinor: 1,
      currency: "USD",
      evidence: { kind: "buyer_statement", id: signal },
    };
    expect(
      (await problem(() => h.stack.pipeline.recordValue(h.operator(), o.id, body))).status,
    ).toBe(403);
    expect((await problem(() => h.stack.pipeline.recordValue(h.reader(), o.id, body))).status).toBe(
      403,
    );
    expect(h.stack.pipeline.recordValue(h.administrator(), o.id, body).amountMinor).toBe(1);
  });
});

describe("AI and system actors, and rights", () => {
  it("V7: an AI or system actor cannot move to proposal, close, move back or record a value, and the refusal is audited", async () => {
    const h = buildPipelineHarness();
    const { a, o } = open(h);
    for (const type of ["ai", "system"] as const) {
      const who = h.automated(type);
      for (const body of [
        { to: "proposal", reasonCode: "buyer_confirmed" },
        { to: "lost", reasonCode: "timing" },
        { to: "researched", reasonCode: "correction" },
      ]) {
        expect(await problem(() => move(h, o.id, body, who))).toEqual({
          status: 403,
          codes: ["human_required"],
        });
      }
      const signal = h.buyerConfirm(a.id);
      expect(
        await problem(() =>
          h.stack.pipeline.recordValue(who, o.id, {
            amountMinor: 1,
            currency: "USD",
            evidence: { kind: "buyer_statement", id: signal },
          }),
        ),
      ).toEqual({ status: 403, codes: ["human_required"] });
      expect(
        await problem(() => h.stack.pipeline.open(who, { accountId: a.id, reasonCode: "other" })),
      ).toMatchObject({ status: 403 });
    }
    expect(
      h.one<{ stage: string }>("SELECT stage FROM opportunity WHERE id = ?", o.id)?.stage,
    ).toBe("target_identified");
    expect(h.count("opportunity_value")).toBe(0);
    const refusals = h.rows<{ after_summary: string }>(
      "SELECT after_summary FROM audit_event WHERE action LIKE 'opportunity.%refused' AND outcome = 'denied'",
    );
    expect(refusals.length).toBe(2 * 5);
    expect(refusals.every((r) => r.after_summary.includes("human_required"))).toBe(true);
  });
  it("needs opportunities.edit to move and open, and opportunities.read to read", async () => {
    const h = buildPipelineHarness();
    const { a, o } = open(h);
    expect(
      (await problem(() => move(h, o.id, { to: "scoping", reasonCode: "progress" }, h.reader())))
        .status,
    ).toBe(403);
    expect(
      (
        await problem(() =>
          h.stack.pipeline.open(h.reader(), { accountId: a.id, reasonCode: "other" }),
        )
      ).status,
    ).toBe(403);
    expect(h.stack.reader.get(h.reader(), o.id).id).toBe(o.id);
    expect(
      (await problem(() => h.stack.reader.get({ ...h.reader(), permissions: [] }, o.id))).status,
    ).toBe(403);
  });
});

describe("opening", () => {
  it("lets a person re-engage a closed opportunity, and refuses while one is open", async () => {
    const h = buildPipelineHarness();
    const { a, o } = open(h);
    expect(
      (
        await problem(() =>
          h.stack.pipeline.open(h.operator(), { accountId: a.id, reasonCode: "re_engaged" }),
        )
      ).codes,
    ).toEqual(["open_opportunity_exists"]);
    move(h, o.id, { to: "lost", reasonCode: "timing" });
    const again = h.stack.pipeline.open(h.operator(), {
      accountId: a.id,
      previousId: o.id,
      reasonCode: "re_engaged",
    });
    expect(again).toMatchObject({
      accountId: a.id,
      previousId: o.id,
      stage: "target_identified",
      state: "open",
    });
    expect(
      h.outbox("opportunity.created").map((e) => (e as Record<string, unknown>)["previous_id"]),
    ).toEqual([null, o.id]);
    expect(
      (
        await problem(() =>
          h.stack.pipeline.open(h.operator(), {
            accountId: a.id,
            previousId: o.id,
            reasonCode: "re_engaged",
          }),
        )
      ).codes,
    ).toEqual(["open_opportunity_exists"]);
  });
  it("checks the account, the reason and the earlier opportunity", async () => {
    const h = buildPipelineHarness();
    const a = h.account("check-account");
    expect(
      (
        await problem(() =>
          h.stack.pipeline.open(h.operator(), { accountId: "missing", reasonCode: "other" }),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await problem(() =>
          h.stack.pipeline.open(h.operator(), { accountId: a.id, reasonCode: "because" }),
        )
      ).codes,
    ).toEqual(["reason_invalid"]);
    expect(
      (
        await problem(() =>
          h.stack.pipeline.open(h.operator(), {
            accountId: a.id,
            previousId: "nope",
            reasonCode: "other",
          }),
        )
      ).codes,
    ).toEqual(["previous_invalid"]);
  });
  it("records an excluded account only as disqualified", () => {
    const h = buildPipelineHarness();
    const helix = h.helixbio();
    const o = h.stack.pipeline.open(h.operator(), { accountId: helix.o.id, reasonCode: "other" });
    expect(o).toMatchObject({ stage: "disqualified", state: "closed", flags: ["icp_excluded"] });
    expect(h.outbox("outcome.recorded")).toEqual([
      expect.objectContaining({ result: "disqualified", reason_code: "icp_excluded" }),
    ]);
  });
});
