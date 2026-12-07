import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { outcomesForHypothesis } from "../src/modules/opportunities/index.js";
import { buildPipelineHarness, type PipelineHarness } from "../test-support/pipeline-harness.js";

// Feature 012 task T032 (quickstart V12 to V15): outcomes that cite hypotheses without ever changing them, a deferral
// that sends nothing, corrections as new rows, feedback with its evidence rule, and qualification events.
async function problem(fn: () => unknown) {
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return { status: error.status, codes: error.codes ?? [] };
  }
  throw new Error("expected a refusal");
}
const open = (h: PipelineHarness, accountId: string) =>
  h.stack.pipeline.open(h.operator(), { accountId, reasonCode: "new_interest" });
const move = (h: PipelineHarness, id: string, body: Record<string, unknown>) =>
  h.stack.pipeline.move(h.operator(), id, body);
const hypothesisState = (h: PipelineHarness, id: string) => ({
  row: h.one("SELECT status, updated_at, acceptance FROM account_hypothesis WHERE id = ?", id),
  decisions: h.count("hypothesis_status_decision"),
});

describe("outcomes", () => {
  it("V12: won records the offer, paid type and verdicts, and changes no hypothesis", async () => {
    const h = buildPipelineHarness();
    const n = h.northvale();
    const o = open(h, n.o.id);
    move(h, o.id, { to: "proposal", reasonCode: "buyer_confirmed" });
    const before = hypothesisState(h, n.h);
    const won = move(h, o.id, {
      to: "won",
      reasonCode: "scope_agreed",
      outcome: {
        offerKey: "offer-1",
        paidTypeKey: "input-audit",
        hypotheses: [{ hypothesisId: n.h, verdict: "validated" }],
        notes: "Scope agreed after the working session.",
      },
    });
    expect(won.outcomes[0]).toMatchObject({
      result: "won",
      offerKey: "offer-1",
      paidTypeKey: "input-audit",
      hypotheses: [{ hypothesisId: n.h, verdict: "validated" }],
    });
    expect(hypothesisState(h, n.h)).toEqual(before);
    const listed = h.db.transaction((tx) => outcomesForHypothesis(tx, n.h));
    expect(listed).toEqual([
      expect.objectContaining({ opportunityId: o.id, result: "won", verdict: "validated" }),
    ]);
    expect(
      (
        await problem(() =>
          move(h, open(h, h.account("other-1").id).id, {
            to: "lost",
            reasonCode: "timing",
            outcome: { hypotheses: [{ hypothesisId: n.h, verdict: "rejected" }] },
          }),
        )
      ).codes,
    ).toEqual(["hypothesis_account_mismatch"]);
    expect(
      (
        await problem(() =>
          move(h, open(h, h.account("other-2").id).id, {
            to: "lost",
            reasonCode: "timing",
            outcome: { hypotheses: [{ hypothesisId: "missing", verdict: "rejected" }] },
          }),
        )
      ).codes,
    ).toEqual(["hypothesis_not_found"]);
  });
  it("V13: a deferral keeps its reason and revisit date and sends nothing on that date", async () => {
    const h = buildPipelineHarness();
    const metro = h.account("metro-health-partners");
    const o = open(h, metro.id);
    const d = move(h, o.id, {
      to: "deferred",
      reasonCode: "no_economic_buyer",
      outcome: { revisitOn: "2026-12-10", notes: "Problem confirmed; no economic buyer yet." },
    });
    expect(d.outcomes[0]).toMatchObject({
      result: "deferred",
      reasonCode: "no_economic_buyer",
      revisitOn: "2026-12-10",
    });
    h.advanceToDay(60);
    h.stack.watcher.run();
    expect(h.outbox("message.sent")).toEqual([]);
    expect(h.count("send_attempt")).toBe(0);
    expect(h.count("campaign_recipient")).toBe(0);
  });
  it("a correction is a new outcome with the reason, and the earlier one is kept", async () => {
    const h = buildPipelineHarness();
    const n = h.northvale();
    const o = open(h, n.o.id);
    const closed = move(h, o.id, {
      to: "lost",
      reasonCode: "no_budget",
      outcome: { notes: "No budget." },
    });
    const first = closed.outcomes[0]!;
    const corrected = h.stack.outcomes.correct(h.operator(), o.id, {
      correctsId: first.id,
      correctionReason: "The reason was entered wrongly.",
      hypotheses: [{ hypothesisId: n.h, verdict: "rejected" }],
      notes: "Corrected notes.",
    });
    expect(corrected).toMatchObject({
      result: "lost",
      reasonCode: "no_budget",
      correctsId: first.id,
      correctionReason: "The reason was entered wrongly.",
      hypotheses: [{ hypothesisId: n.h, verdict: "rejected" }],
    });
    const detail = h.stack.reader.get(h.operator(), o.id);
    expect(detail.outcomes.map((x) => x.id)).toEqual([first.id, corrected.id]);
    expect(detail.outcomes[0]?.notes).toBe("No budget.");
    expect(h.outbox("outcome.recorded")).toHaveLength(2);
    expect(
      (
        await problem(() =>
          h.stack.outcomes.correct(h.operator(), o.id, {
            correctsId: "missing",
            correctionReason: "A reason here.",
          }),
        )
      ).codes,
    ).toEqual(["unknown_outcome"]);
    expect(
      (
        await problem(() =>
          h.stack.outcomes.correct(h.operator(), o.id, {
            correctsId: first.id,
            correctionReason: "A reason here.",
            revisitOn: "2027-01-01",
          }),
        )
      ).codes,
    ).toEqual(["revisit_not_allowed"]);
    expect(
      (
        await problem(() =>
          h.stack.outcomes.correct(h.reader(), o.id, {
            correctsId: first.id,
            correctionReason: "A reason here.",
          }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await problem(() =>
          h.stack.outcomes.correct(h.operator(), o.id, {
            correctsId: first.id,
            correctionReason: "AI-ready after all.",
          }),
        )
      ).codes,
    ).toEqual(["restricted_phrase"]);
  });
  it("refuses a correction before the opportunity is closed", async () => {
    const h = buildPipelineHarness();
    const o = open(h, h.account("not-closed").id);
    expect(
      (
        await problem(() =>
          h.stack.outcomes.correct(h.operator(), o.id, {
            correctsId: "x",
            correctionReason: "A reason here.",
          }),
        )
      ).codes,
    ).toEqual(["unknown_outcome"]);
  });
});

describe("feedback", () => {
  it("V15: marks buyer-confirmed only with a buyer statement that resolves, and refuses patient-like text and AI-ready", async () => {
    const h = buildPipelineHarness();
    const n = h.northvale();
    const o = open(h, n.o.id);
    const confirmed = h.buyerConfirm(n.o.id);
    const asBuyer = h.stack.outcomes.recordFeedback(h.operator(), o.id, {
      subjectKind: "offer",
      subjectId: "offer-1",
      source: "buyer_statement",
      summary: "The buyer said the session was useful.",
      evidenceRefs: [{ kind: "buyer_statement", id: confirmed }],
    });
    expect(asBuyer).toMatchObject({ evidenceStatus: "buyer_confirmed", source: "buyer_statement" });
    const observed = h.stack.outcomes.recordFeedback(h.operator(), o.id, {
      subjectKind: "workshop",
      subjectId: "w1",
      source: "internal_observation",
      summary: "The session ran over time.",
    });
    expect(observed.evidenceStatus).toBe("observed");
    const noRef = h.stack.outcomes.recordFeedback(h.operator(), o.id, {
      subjectKind: "proposal",
      subjectId: "p1",
      source: "buyer_statement",
      summary: "The buyer may want a shorter proposal.",
    });
    expect(noRef.evidenceStatus).toBe("observed");
    const unconfirmed = h.signal(n.o.id);
    expect(
      (
        await problem(() =>
          h.stack.outcomes.recordFeedback(h.operator(), o.id, {
            subjectKind: "offer",
            subjectId: "o",
            source: "buyer_statement",
            summary: "A claim.",
            evidenceRefs: [{ kind: "buyer_statement", id: unconfirmed }],
          }),
        )
      ).codes,
    ).toEqual(["evidence_not_buyer_confirmed"]);
    expect(
      (
        await problem(() =>
          h.stack.outcomes.recordFeedback(h.operator(), o.id, {
            subjectKind: "offer",
            subjectId: "o",
            source: "buyer_statement",
            summary: "A claim.",
            evidenceRefs: [{ kind: "buyer_statement", id: "missing" }],
          }),
        )
      ).codes,
    ).toEqual(["evidence_not_found"]);
    expect(
      (
        await problem(() =>
          h.stack.outcomes.recordFeedback(h.operator(), o.id, {
            subjectKind: "offer",
            subjectId: "o",
            source: "internal_observation",
            summary: "Patient: Jordan Testcase, MRN: 00123456, admitted.",
          }),
        )
      ).codes,
    ).toEqual(["phi_guard"]);
    expect(
      (
        await problem(() =>
          h.stack.outcomes.recordFeedback(h.operator(), o.id, {
            subjectKind: "offer",
            subjectId: "o",
            source: "internal_observation",
            summary: "It makes the data AI-ready.",
          }),
        )
      ).codes,
    ).toEqual(["restricted_phrase"]);
    expect(h.stack.reader.get(h.operator(), o.id).feedback).toHaveLength(3);
    expect(
      (
        await problem(() =>
          h.stack.outcomes.recordFeedback(h.reader(), o.id, {
            subjectKind: "offer",
            subjectId: "o",
            source: "internal_observation",
            summary: "x",
          }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await problem(() =>
          h.stack.outcomes.recordFeedback(h.operator(), "missing", {
            subjectKind: "offer",
            subjectId: "o",
            source: "internal_observation",
            summary: "x",
          }),
        )
      ).status,
    ).toBe(404);
  });
});

describe("qualification events", () => {
  it("V14: each confirmed fact, rule result, outcome and scoping call adds one event with the old and new status, once per source event", async () => {
    const h = buildPipelineHarness();
    const q = await h.open(6);
    h.stack.watcher.run();
    h.confirmPerson(q.id, "economic_buyer");
    h.confirmFunding(q.id);
    h.scoping.recordCall(h.lead(), q.id, { calledOn: "2026-11-19", attendees: "Lead, buyer lead" });
    h.stack.watcher.run();
    const opp = h.one<{ id: string }>(
      "SELECT id FROM opportunity WHERE account_id = ?",
      q.accountId,
    )!;
    const events = h.stack.reader.get(h.lead(), opp.id).qualificationEvents;
    const items = events.map((e) => e.item);
    expect(items).toEqual(
      expect.arrayContaining(["economic_buyer", "funding_path", "scoping_call"]),
    );
    const econ = events.find((e) => e.item === "economic_buyer")!;
    expect(econ).toMatchObject({
      oldStatus: "unknown",
      newStatus: "confirmed",
      sourceKind: "qualification",
      sourceId: q.id,
    });
    expect(events.find((e) => e.item === "scoping_call")).toMatchObject({
      oldStatus: null,
      newStatus: "recorded",
    });
    const before = h.count("qualification_event");
    h.db.raw
      .prepare(
        "UPDATE opportunity_cursor SET last_occurred_at = '1970-01-01T00:00:00.000Z', last_event_id = ''",
      )
      .run();
    h.stack.watcher.run();
    expect(h.count("qualification_event")).toBe(before);
    // a rule result and an outcome each add one more
    h.outcomes.record(h.lead(), q.id, { outcome: "defer", reasonKey: "no_response" });
    h.stack.watcher.run();
    const after = h.stack.reader.get(h.lead(), opp.id).qualificationEvents;
    expect(after.length).toBeGreaterThan(events.length);
    expect(after.some((e) => e.item === "outcome" && e.newStatus === "defer")).toBe(true);
  });
});
