import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildQualificationHarness } from "../test-support/qualification-harness.js";

// Feature 008 task T049 (quickstart V12, V25; spec FR-025, FR-026).
async function problem(fn: () => unknown) {
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return { status: error.status, codes: error.codes ?? [], detail: error.message };
  }
  throw new Error("expected a refusal");
}
const sprint = {
  engagementTypeKey: "sender_readiness_sprint",
  formats: ["HL7 v2"],
  sources: ["Source system A"],
  senders: ["Sender A"],
  useCase: "Onboard senders faster",
  environment: "test environment",
};
async function qualified(h: ReturnType<typeof buildQualificationHarness>) {
  const q = await h.open(1);
  h.confirmPerson(q.id, "economic_buyer");
  h.confirmFunding(q.id);
  return q;
}

describe("recording an outcome", () => {
  it("refuses qualified while the rules say not sales-qualified, and stores nothing", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    h.confirmPerson(q.id, "economic_buyer");
    expect(
      (await problem(() => h.outcomes.record(h.lead(), q.id, { outcome: "qualified" }))).codes,
    ).toEqual(["not_sales_qualified"]);
    expect(h.detail(q.id).outcomes).toEqual([]);
    expect(h.auditActions("qualification.outcome.refused")).toHaveLength(1);
  });
  it("stores not qualified and defer with their reasons, the evaluation and sql_met", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const notQ = h.outcomes.record(h.lead(), q.id, {
      outcome: "not_qualified",
      reasonKey: "no_clear_owner",
    });
    expect(notQ).toMatchObject({
      outcome: "not_qualified",
      reasonKey: "no_clear_owner",
      sqlMet: false,
    });
    const defer = h.outcomes.record(h.lead(), q.id, {
      outcome: "defer",
      reasonKey: "timing_not_established",
      revisitOn: "2027-02-01",
      changeReason: "Timing is still open",
    });
    expect(defer).toMatchObject({ revisitOn: "2027-02-01" });
    const d = h.detail(q.id);
    expect(d.outcomes.map((o) => o.outcome)).toEqual(["not_qualified", "defer"]);
    expect(d.outcome).toBe("defer");
    const row = h.db.raw
      .prepare("SELECT evaluation_id FROM qualification_outcome ORDER BY rowid LIMIT 1")
      .get() as { evaluation_id: string };
    expect(row.evaluation_id).toBe(d.evaluation.id);
    expect(h.outbox("message.sent")).toEqual([]);
  });
  it("needs a reason, notes for other, and a change reason from the second entry on", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    expect(
      (await problem(() => h.outcomes.record(h.lead(), q.id, { outcome: "defer" }))).codes,
    ).toEqual(["reason_required"]);
    expect(
      (
        await problem(() =>
          h.outcomes.record(h.lead(), q.id, { outcome: "defer", reasonKey: "other" }),
        )
      ).codes,
    ).toEqual(["notes_required"]);
    h.outcomes.record(h.lead(), q.id, {
      outcome: "defer",
      reasonKey: "other",
      notes: "Buyer is on leave",
    });
    expect(
      (
        await problem(() =>
          h.outcomes.record(h.lead(), q.id, { outcome: "defer", reasonKey: "no_response" }),
        )
      ).codes,
    ).toEqual(["change_reason_required"]);
  });
  it("refuses notes with a price or patient-like text", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    expect(
      (
        await problem(() =>
          h.outcomes.record(h.lead(), q.id, {
            outcome: "defer",
            reasonKey: "other",
            notes: "The pricing was too high",
          }),
        )
      ).codes,
    ).toContain("price_stated");
    expect(
      (
        await problem(() =>
          h.outcomes.record(h.lead(), q.id, {
            outcome: "defer",
            reasonKey: "other",
            notes: "Patient: Jordan Testcase, MRN: 00123456, admitted.",
          }),
        )
      ).codes,
    ).toContain("phi_guard");
  });
  it("publishes the outcome in qualification.updated and needs the confirm right", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    h.outcomes.record(h.lead(), q.id, { outcome: "not_qualified", reasonKey: "no_response" });
    expect(h.outbox("qualification.updated").at(-1)?.payload).toMatchObject({
      outcome: "not_qualified",
    });
    expect(
      (
        await problem(() =>
          h.outcomes.record(h.operator(), q.id, {
            outcome: "defer",
            reasonKey: "no_response",
            changeReason: "x1x",
          }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await problem(() =>
          h.outcomes.record(h.reader(), q.id, {
            outcome: "defer",
            reasonKey: "no_response",
            changeReason: "x1x",
          }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await problem(() =>
          h.outcomes.record(h.automated("ai"), q.id, {
            outcome: "defer",
            reasonKey: "no_response",
            changeReason: "x1x",
          }),
        )
      ).status,
    ).toBe(403);
  });
});

describe("the outcome and a scope request (V25)", () => {
  it("blocks creation and revision after not qualified or defer, allows with none yet, and a new qualified entry re-allows", async () => {
    const h = buildQualificationHarness();
    const q = await qualified(h);
    // No outcome yet: creation is allowed.
    const created = h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...sprint });
    h.outcomes.record(h.lead(), q.id, { outcome: "defer", reasonKey: "timing_not_established" });
    const blocked = h.scopeRequests.get(h.lead(), created.id);
    expect(blocked).toMatchObject({ supported: false, notice: "no_longer_supported" });
    const content = Object.fromEntries(
      Object.entries(sprint).filter(([key]) => key !== "engagementTypeKey"),
    ) as Omit<typeof sprint, "engagementTypeKey">;
    expect(
      (
        await problem(() =>
          h.scopeRequests.revise(h.lead(), created.id, {
            ...content,
            changeReason: "Again",
            lockNo: created.lockNo,
          }),
        )
      ).codes,
    ).toEqual(["not_supported"]);
    h.scopeRequests.withdraw(h.lead(), created.id, {
      reason: "Deferred by the buyer",
      lockNo: created.lockNo,
    });
    expect(
      (await problem(() => h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...sprint })))
        .codes,
    ).toEqual(["outcome_blocks"]);
    h.outcomes.record(h.lead(), q.id, {
      outcome: "qualified",
      changeReason: "The buyer is ready now",
    });
    expect(h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...sprint }).state).toBe(
      "requested",
    );
  });
});
