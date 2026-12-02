import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildQualificationHarness } from "../test-support/qualification-harness.js";

// Feature 008 task T060 (quickstart V26; spec FR-027, SC-008). The fake clock starts on Thursday
// 2026-11-19, so the Offer 6 session is due on Thursday 2026-11-26.
async function problem(fn: () => unknown) {
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return { status: error.status, codes: error.codes ?? [], detail: error.message };
  }
  throw new Error("expected a refusal");
}

describe("the Offer 6 scoping-call list", () => {
  it("lists a held Offer 6 workshop with its due date, even before a qualification exists, and never Offer 1", async () => {
    const h = buildQualificationHarness();
    const six = await h.heldWorkshop(6);
    await h.heldWorkshop(1);
    const items = h.scoping.due(h.operator());
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      workshopId: six.id,
      qualificationId: null,
      sessionDate: "2026-11-19",
      dueOn: "2026-11-26",
      overdueBusinessDays: 0,
      targetBusinessDays: 5,
    });
  });
  it("does not list a requested or cancelled Offer 6 workshop", async () => {
    const h = buildQualificationHarness();
    h.workshops.convert(h.operator(), (await h.linkedIntake(6)).requestId);
    expect(h.scoping.due(h.operator())).toEqual([]);
  });
  it("counts business days overdue and flags approaching", async () => {
    const h = buildQualificationHarness();
    await h.heldWorkshop(6);
    expect(h.scoping.due(h.operator())[0]).toMatchObject({ approaching: false });
    h.advanceDays(5); // Tuesday 24th: two business days before
    expect(h.scoping.due(h.operator())[0]).toMatchObject({
      overdueBusinessDays: 0,
      approaching: true,
    });
    h.advanceDays(2); // Thursday 26th: due today
    expect(h.scoping.due(h.operator())[0]).toMatchObject({
      overdueBusinessDays: 0,
      approaching: true,
    });
    h.advanceDays(1); // Friday 27th
    expect(h.scoping.due(h.operator())[0]).toMatchObject({
      overdueBusinessDays: 1,
      approaching: false,
    });
  });
  it("clears after a scoping call is recorded, with checks on its date", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(6);
    h.advanceDays(8);
    expect(h.scoping.due(h.lead())[0]?.overdueBusinessDays).toBeGreaterThan(0);
    expect(
      (
        await problem(() =>
          h.scoping.recordCall(h.lead(), q.id, {
            calledOn: "2026-11-18",
            attendees: "Lead, buyer lead",
          }),
        )
      ).codes,
    ).toEqual(["date_invalid"]);
    expect(
      (
        await problem(() =>
          h.scoping.recordCall(h.lead(), q.id, {
            calledOn: "2026-12-31",
            attendees: "Lead, buyer lead",
          }),
        )
      ).codes,
    ).toEqual(["date_invalid"]);
    expect(
      h.scoping.recordCall(h.lead(), q.id, {
        calledOn: "2026-11-25",
        attendees: "Lead, buyer lead",
        note: "Agreed to scope one use case",
      }),
    ).toMatchObject({ calledOn: "2026-11-25" });
    expect(h.scoping.due(h.lead())).toEqual([]);
    expect(h.auditActions("qualification.scoping_call.%").map((a) => a.outcome)).toEqual([
      "denied",
      "denied",
      "success",
    ]);
  });
  it("clears after an outcome is recorded, and orders nearest due first", async () => {
    const h = buildQualificationHarness();
    const first = await h.open(6);
    h.advanceDays(1);
    const second = await h.open(6);
    const items = h.scoping.due(h.lead());
    expect(items.map((i) => i.qualificationId)).toEqual([first.id, second.id]);
    h.outcomes.record(h.lead(), first.id, { outcome: "defer", reasonKey: "no_response" });
    expect(h.scoping.due(h.lead()).map((i) => i.qualificationId)).toEqual([second.id]);
  });
  it("checks free text, needs the edit right and sends nothing", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(6);
    expect(
      (
        await problem(() =>
          h.scoping.recordCall(h.lead(), q.id, {
            calledOn: "2026-11-19",
            attendees: "Lead",
            note: "Patient: Jordan Testcase, MRN: 00123456, admitted.",
          }),
        )
      ).codes,
    ).toContain("phi_guard");
    expect(
      (
        await problem(() =>
          h.scoping.recordCall(h.operator(), q.id, {
            calledOn: "2026-11-19",
            attendees: "Lead, buyer",
          }),
        )
      ).status,
    ).toBe(403);
    expect(h.outbox("message.sent")).toEqual([]);
  });
});

describe("a scoping call is for Offer 6 only", () => {
  it("refuses one on an Offer 1 qualification", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    expect(
      (
        await problem(() =>
          h.scoping.recordCall(h.lead(), q.id, { calledOn: h.today(), attendees: "Lead, buyer" }),
        )
      ).codes,
    ).toEqual(["scoping_not_applicable"]);
    expect(h.scoping.approachingDays).toBe(2);
  });
});
