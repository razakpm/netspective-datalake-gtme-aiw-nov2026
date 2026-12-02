import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildQualificationHarness } from "../test-support/qualification-harness.js";

// Feature 008 task T074 (quickstart V28, V30; spec FR-028, FR-030): every right is enforced in the services,
// an automated actor can never confirm, record an outcome or create a scope request, and every write writes
// one audit record on success and one on refusal, with no value, name, note, reason or text in it.
async function problem(fn: () => unknown) {
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return { status: error.status, codes: error.codes ?? [] };
  }
  throw new Error("expected a refusal");
}
const scope = {
  qualificationId: "",
  engagementTypeKey: "sender_readiness_sprint",
  formats: ["HL7 v2"],
  sources: ["Source system A"],
  senders: ["Sender A"],
  useCase: "Onboard senders faster",
  environment: "test environment",
};

describe("who may do what (V28)", () => {
  it("lets an operator and a reader read, and refuses each write", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const fact = h.fact(q.id, "impact");
    const note = h.buyerNote(q.id);
    for (const actor of [h.operator(), h.reader()]) {
      expect(h.reader_().list(actor).length).toBe(1);
      expect(h.reader_().detail(actor, q.id).id).toBe(q.id);
      const writes: (() => unknown)[] = [
        () => h.qualifications.open(actor, { workshopId: "x" }),
        () =>
          h.qualifications.addProblemStatement(actor, q.id, {
            statement: "A statement long enough",
          }),
        () => h.evidence.add(actor, q.id, { kind: "record", evidenceRefId: "x" }),
        () => h.evidence.flag(actor, note.id, { reason: "Contradicted" }),
        () => h.facts.record(actor, fact.id, { status: "unknown", lockNo: fact.lockNo }),
        () => h.facts.confirm(actor, fact.id, { lockNo: fact.lockNo }),
        () => h.outcomes.record(actor, q.id, { outcome: "defer", reasonKey: "no_response" }),
        () => h.scoping.recordCall(actor, q.id, { calledOn: h.today(), attendees: "Lead" }),
        () =>
          h.rules.propose(actor, { content: { offers: {} }, rationale: "A reasonable rationale" }),
        () => h.scopeRequests.create(actor, { ...scope, qualificationId: q.id }),
      ];
      for (const write of writes) expect((await problem(write)).status).toBe(403);
    }
    expect(h.fact(q.id, "impact").status).toBe("unknown");
  });
  it("lets a lead record but not approve a rule, and an administrator approve another person's proposal", async () => {
    const h = buildQualificationHarness();
    const proposed = h.rules.propose(h.lead(), {
      content: { offers: { "offer-1": { conditions: ["economic_buyer_named_confirmed"] } } },
      rationale: "Offer 1 needs only the buyer",
    });
    expect((await problem(() => h.rules.approve(h.lead(), proposed.id))).status).toBe(403);
    expect(h.rules.approve(h.admin(), proposed.id).status).toBe("approved");
  });
  it("lets an AI or system actor do nothing that changes a qualification", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const fact = h.fact(q.id, "economic_buyer");
    for (const type of ["ai", "system"] as const) {
      const a = h.automated(type);
      const writes: (() => unknown)[] = [
        () => h.facts.confirm(a, fact.id, { lockNo: fact.lockNo }),
        () => h.facts.record(a, fact.id, { status: "unknown", lockNo: fact.lockNo }),
        () => h.outcomes.record(a, q.id, { outcome: "defer", reasonKey: "no_response" }),
        () => h.scopeRequests.create(a, { ...scope, qualificationId: q.id }),
        () => h.rules.approve(a, "anything"),
        () => h.qualifications.open(a, { workshopId: "x" }),
      ];
      for (const write of writes) expect((await problem(write)).status).toBe(403);
    }
  });
});

describe("one audit record per write, success and refusal (V30)", () => {
  it("writes each with who and what, and no value, name, note, reason or text", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const note = h.buyerNote(q.id, { note: "SECRET-NOTE-TEXT said on the call by the buyer lead" });
    h.evidence.flag(h.lead(), note.id, { reason: "SECRET-REASON-TEXT contradicted" });
    const fact = h.fact(q.id, "economic_buyer");
    h.facts.confirm(h.lead(), fact.id, {
      source: "call",
      occurredOn: h.today(),
      evidenceIds: [note.id],
      value: { name: "SECRET-NAME Example", role: "SECRET-ROLE" },
      lockNo: fact.lockNo,
    });
    await problem(() => h.facts.confirm(h.lead(), fact.id, { lockNo: 99 }));
    h.qualifications.addProblemStatement(h.lead(), q.id, {
      statement: "SECRET-STATEMENT about onboarding delay",
    });
    h.outcomes.record(h.lead(), q.id, {
      outcome: "defer",
      reasonKey: "other",
      notes: "SECRET-OUTCOME-NOTES here",
    });
    const six = await h.open(6);
    h.scoping.recordCall(h.lead(), six.id, {
      calledOn: h.today(),
      attendees: "SECRET-ATTENDEES",
      note: "SECRET-CALL-NOTE",
    });
    const rows = JSON.stringify([
      h.db.raw
        .prepare("SELECT action, outcome, actor_id, before_summary, after_summary FROM audit_event")
        .all(),
      h.db.raw.prepare("SELECT type, payload FROM outbox_event").all(),
    ]);
    expect(rows).not.toMatch(/SECRET-/);
    const actions = h.auditActions("qualification.%").map((a) => `${a.action}:${a.outcome}`);
    for (const expected of [
      "qualification.open:success",
      "qualification.evidence.add:success",
      "qualification.evidence.flag:success",
      "qualification.fact.confirm:success",
      "qualification.fact.confirm.refused:denied",
      "qualification.problem_statement.add:success",
      "qualification.outcome.record:success",
      "qualification.scoping_call.record:success",
    ]) {
      expect(actions).toContain(expected);
    }
    expect(actions.filter((a) => a === "qualification.fact.confirm:success")).toHaveLength(1);
  });
});
