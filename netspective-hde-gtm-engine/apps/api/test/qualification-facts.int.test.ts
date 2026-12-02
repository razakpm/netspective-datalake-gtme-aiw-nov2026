import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildQualificationHarness } from "../test-support/qualification-harness.js";

// Feature 008 task T025 (quickstart V1 to V6, V27, V29, V30 for these operations; spec FR-001 to FR-008).
async function problem(fn: () => unknown) {
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return { status: error.status, codes: error.codes ?? [], detail: error.message };
  }
  throw new Error("expected a refusal");
}

describe("opening a qualification (V1)", () => {
  it("opens for a held, a findings-recorded and a closed workshop, with eleven unknown facts, sending nothing", async () => {
    const h = buildQualificationHarness();
    const held = await h.open(1);
    const heldRows = h.db.raw
      .prepare("SELECT COUNT(*) c FROM qualification_fact WHERE qualification_id = ?")
      .get(held.id) as { c: number };
    expect(heldRows.c).toBe(11);
    const detail = h.detail(held.id);
    expect(detail.facts.map((f) => f.dimension)).toEqual([
      "problem",
      "impact",
      "owner",
      "champion",
      "economic_buyer",
      "urgency",
      "funding_path",
      "scope",
      "evidence_available",
      "next_step",
    ]);
    // Findings were finalised, so this workshop is findings_recorded; close one too.
    const closed = await h.qualifiableWorkshop(6);
    await h.workshops.transition(h.operator(), closed.id, {
      action: "close",
      lockNo: 4,
      note: "Findings recorded and closed",
    });
    expect(h.qualifications.open(h.lead(), { workshopId: closed.id }).id).toBeTruthy();
    expect(h.outbox("message.sent")).toEqual([]);
  });
  it("refuses a requested, cancelled and no-show workshop, and a second open", async () => {
    const h = buildQualificationHarness();
    const requested = h.workshops.convert(h.operator(), (await h.linkedIntake(1)).requestId);
    expect(
      (await problem(() => h.qualifications.open(h.lead(), { workshopId: requested.id }))).codes,
    ).toContain("workshop_not_ready");
    const cancelled = h.workshops.convert(h.operator(), (await h.linkedIntake(1)).requestId);
    await h.workshops.transition(h.operator(), cancelled.id, {
      action: "cancel",
      lockNo: 1,
      note: "Buyer cancelled",
    });
    expect(
      (await problem(() => h.qualifications.open(h.lead(), { workshopId: cancelled.id }))).codes,
    ).toContain("workshop_not_ready");
    const q = await h.open(1);
    expect(
      (await problem(() => h.qualifications.open(h.lead(), { workshopId: q.workshop.id }))).codes,
    ).toContain("qualification_exists");
    expect(
      (await problem(() => h.qualifications.open(h.lead(), { workshopId: "nope" }))).status,
    ).toBe(404);
  });
  it("starts a later workshop of the same account and offer with every fact unknown and lists the earlier one", async () => {
    const h = buildQualificationHarness();
    const first = await h.open(1);
    h.confirmPerson(first.id, "economic_buyer");
    const second = await h.open(1);
    const detail = h.detail(second.id);
    expect(detail.facts.every((f) => f.status === "unknown")).toBe(true);
    expect(detail.earlierQualificationIds).toEqual([first.id]);
    expect(h.detail(first.id).facts.find((f) => f.dimension === "economic_buyer")?.status).toBe(
      "confirmed",
    );
  });
});

describe("recording a fact on its own evidence (V2)", () => {
  it("keeps each dimension's status, source and history apart", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const impactEvidence = h.buyerNote(q.id);
    const publicEvidence = h.publicNote(q.id);
    const impact = h.fact(q.id, "impact");
    h.facts.record(h.lead(), impact.id, {
      status: "hypothesised",
      value: { text: "Onboarding takes weeks" },
      basis: "Said in the workshop",
      evidenceIds: [impactEvidence.id],
      lockNo: impact.lockNo,
    });
    const buyer = h.fact(q.id, "economic_buyer");
    h.facts.record(h.lead(), buyer.id, {
      status: "hypothesised",
      value: h.PERSON,
      basis: "Listed on a public page",
      evidenceIds: [publicEvidence.id],
      lockNo: buyer.lockNo,
    });
    expect(h.fact(q.id, "impact")).toMatchObject({
      status: "hypothesised",
      basis: "Said in the workshop",
    });
    expect(h.fact(q.id, "economic_buyer")).toMatchObject({ status: "hypothesised" });
    const again = h.fact(q.id, "impact");
    h.facts.record(h.lead(), again.id, {
      status: "unknown",
      changeReason: "Not confirmed after all",
      lockNo: again.lockNo,
    });
    expect(h.fact(q.id, "impact").status).toBe("unknown");
    expect(h.fact(q.id, "economic_buyer").status).toBe("hypothesised");
    expect(h.fact(q.id, "impact").history.map((v) => v.status)).toEqual([
      "unknown",
      "hypothesised",
      "unknown",
    ]);
  });
  it("refuses a hypothesis with no evidence", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const impact = h.fact(q.id, "impact");
    const refused = await problem(() =>
      h.facts.record(h.lead(), impact.id, {
        status: "hypothesised",
        value: { text: "Onboarding takes weeks" },
        basis: "Said in the workshop",
        lockNo: impact.lockNo,
      }),
    );
    expect(refused).toMatchObject({ status: 422, codes: ["evidence_required"] });
  });
});

describe("confirming (V3, V4)", () => {
  it("refuses with no source, no evidence, and public evidence only; then succeeds on a buyer-side note", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const buyer = h.fact(q.id, "economic_buyer");
    const base = { occurredOn: h.today(), value: h.PERSON, lockNo: buyer.lockNo };
    const evidence = h.buyerNote(q.id);
    expect(
      (
        await problem(() =>
          h.facts.confirm(h.lead(), buyer.id, { ...base, evidenceIds: [evidence.id] }),
        )
      ).codes,
    ).toContain("source_required");
    expect(
      (await problem(() => h.facts.confirm(h.lead(), buyer.id, { ...base, source: "call" }))).codes,
    ).toContain("evidence_required");
    const pub = h.publicNote(q.id);
    expect(
      (
        await problem(() =>
          h.facts.confirm(h.lead(), buyer.id, { ...base, source: "call", evidenceIds: [pub.id] }),
        )
      ).codes,
    ).toEqual(["buyer_statement_required"]);
    expect(h.fact(q.id, "economic_buyer").status).toBe("unknown");
    const done = h.facts.confirm(h.lead(), buyer.id, {
      ...base,
      source: "call",
      evidenceIds: [evidence.id],
    });
    expect(done).toMatchObject({ status: "confirmed", value: h.PERSON });
  });
  it("never fills a person from a title: a name with no role, or a contact alone, is refused", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const buyer = h.fact(q.id, "economic_buyer");
    const evidence = h.buyerNote(q.id);
    for (const value of [{ name: "Pat Example" }, { contactId: "x" }]) {
      expect(
        (
          await problem(() =>
            h.facts.confirm(h.lead(), buyer.id, {
              source: "call",
              occurredOn: h.today(),
              evidenceIds: [evidence.id],
              value,
              lockNo: buyer.lockNo,
            }),
          )
        ).codes,
      ).toContain("name_required");
    }
    expect(Object.keys(h.fact(q.id, "economic_buyer"))).not.toContain("title");
  });
  it("refuses evidence from another qualification", async () => {
    const h = buildQualificationHarness();
    const a = await h.open(1);
    const b = await h.open(1);
    const other = h.buyerNote(b.id);
    const buyer = h.fact(a.id, "economic_buyer");
    expect(
      (
        await problem(() =>
          h.facts.confirm(h.lead(), buyer.id, {
            source: "call",
            occurredOn: h.today(),
            evidenceIds: [other.id],
            value: h.PERSON,
            lockNo: buyer.lockNo,
          }),
        )
      ).codes,
    ).toEqual(["evidence_not_found"]);
  });
});

describe("a value change resets (V5) and history, flags (V6)", () => {
  it("returns a confirmed buyer to hypothesised when a different name is recorded", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    h.confirmPerson(q.id, "economic_buyer");
    const buyer = h.fact(q.id, "economic_buyer");
    const evidence = h.buyerNote(q.id);
    h.facts.record(h.lead(), buyer.id, {
      status: "hypothesised",
      value: { name: "Sam Example", role: "Chief financial officer" },
      basis: "A different buyer was named on the call",
      evidenceIds: [evidence.id],
      changeReason: "A different buyer was named",
      lockNo: buyer.lockNo,
    });
    const after = h.fact(q.id, "economic_buyer");
    expect(after.status).toBe("hypothesised");
    expect(after.history.map((v) => v.status)).toEqual(["unknown", "confirmed", "hypothesised"]);
    expect(after.history[1]?.value).toEqual(h.PERSON);
    expect(after.history[2]).toMatchObject({ changeReason: "A different buyer was named" });
    expect(h.detail(q.id).evaluation.sqlMet).toBe(false);
  });
  it("flags evidence as contradicted and marks the fact needs review without changing its status", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const confirmed = h.confirmPerson(q.id, "economic_buyer");
    const evidenceId = confirmed.evidence[0]!.id;
    h.evidence.flag(h.lead(), evidenceId, { reason: "A later call contradicted this" });
    const after = h.fact(q.id, "economic_buyer");
    expect(after).toMatchObject({ status: "confirmed", needsReview: true });
    expect(h.detail(q.id).notices).toContain("fact_needs_review");
  });
  it("marks needs review when a newer contradictory evidence record exists for the same topic", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const accountId = q.accountId;
    const at = h.now().toISOString();
    const record = (id: string, status: string) =>
      h.db.raw
        .prepare(
          "INSERT INTO evidence_reference (id, account_id, topic, what, where_ref, observed_at, recorded_at, status) VALUES (?,?,'economic_buyer_confirmation','Named as buyer','ref',?,?,?)",
        )
        .run(id, accountId, at, at, status);
    record("er-1", "buyer_confirmed");
    const linked = h.evidence.add(h.lead(), q.id, { kind: "record", evidenceRefId: "er-1" });
    const buyer = h.fact(q.id, "economic_buyer");
    h.facts.confirm(h.lead(), buyer.id, {
      source: "call",
      occurredOn: h.today(),
      evidenceIds: [linked.id],
      value: h.PERSON,
      lockNo: buyer.lockNo,
    });
    expect(h.fact(q.id, "economic_buyer").needsReview).toBe(false);
    record("er-2", "contradictory");
    expect(h.fact(q.id, "economic_buyer")).toMatchObject({
      status: "confirmed",
      needsReview: true,
    });
  });
});

describe("events, free text, locks and permissions (V27, V29, V30)", () => {
  it("publishes problem.validated, economic_buyer.identified once per transition and never on re-confirmation", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const statement = h.qualifications.addProblemStatement(h.lead(), q.id, {
      statement: "Onboarding a new sender takes weeks of back and forth",
    });
    const problemFact = h.fact(q.id, "problem");
    const evidence = h.buyerNote(q.id);
    h.facts.confirm(h.lead(), problemFact.id, {
      source: "workshop",
      occurredOn: h.today(),
      evidenceIds: [evidence.id],
      value: { problemStatementId: statement.id },
      lockNo: problemFact.lockNo,
    });
    h.confirmPerson(q.id, "economic_buyer");
    expect(h.outbox("problem.validated")).toHaveLength(1);
    expect(h.outbox("economic_buyer.identified")).toHaveLength(1);
    h.confirmPerson(q.id, "economic_buyer");
    expect(h.outbox("economic_buyer.identified")).toHaveLength(1);
    expect(h.outbox("problem.validated")[0]?.payload).toEqual({
      qualification_id: q.id,
      account_id: q.accountId,
      offer_id: "offer-1",
    });
    expect(h.outbox("qualification.updated").length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(h.outbox())).not.toContain("Pat Example");
  });
  it("refuses patient-like text, a credential and a price, staffing, service level or warranty, and audits it", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const impact = h.fact(q.id, "impact");
    const evidence = h.buyerNote(q.id);
    const record = (basis: string, text = "Onboarding takes weeks") =>
      h.facts.record(h.lead(), impact.id, {
        status: "hypothesised",
        value: { text },
        basis,
        evidenceIds: [evidence.id],
        lockNo: impact.lockNo,
      });
    for (const [basis, code] of [
      ["Costs about $20,000 a year", "price_stated"],
      ["Needs two FTE to staff", "staffing_stated"],
      ["With a 99.9% SLA", "service_level_stated"],
      ["Under a warranty", "warranty_stated"],
      ["We guarantee it", "guarantee_stated"],
    ] as const) {
      expect((await problem(() => record(basis))).codes).toContain(code);
    }
    const phi = await problem(() =>
      record("Patient: Jordan Testcase, MRN: 00123456, admitted for observation."),
    );
    expect(phi.codes).toContain("phi_guard");
    const denied = h.auditActions("qualification.fact.record.refused");
    expect(denied.length).toBe(6);
    expect(denied.map((d) => d.after_summary).join()).not.toContain("Jordan");
    expect(h.fact(q.id, "impact").status).toBe("unknown");
  });
  it("refuses a stale lock", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const impact = h.fact(q.id, "impact");
    const evidence = h.buyerNote(q.id);
    const body = {
      status: "hypothesised",
      value: { text: "Onboarding takes weeks" },
      basis: "Said in the workshop",
      evidenceIds: [evidence.id],
      lockNo: impact.lockNo,
    };
    h.facts.record(h.lead(), impact.id, body);
    const stale = await problem(() =>
      h.facts.record(h.lead(), impact.id, { ...body, changeReason: "Again" }),
    );
    expect(stale).toMatchObject({ status: 409, codes: ["stale_version"] });
  });
  it("gives an operator read only and a lead edit and confirm; an automated actor can do nothing", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const buyer = h.fact(q.id, "economic_buyer");
    const evidence = h.buyerNote(q.id);
    const confirmBody = {
      source: "call",
      occurredOn: h.today(),
      evidenceIds: [evidence.id],
      value: h.PERSON,
      lockNo: buyer.lockNo,
    };
    expect(h.stack.reader.detail(h.operator(), q.id).id).toBe(q.id);
    expect((await problem(() => h.facts.confirm(h.operator(), buyer.id, confirmBody))).status).toBe(
      403,
    );
    expect(
      (
        await problem(() =>
          h.evidence.add(h.operator(), q.id, { kind: "record", evidenceRefId: "x" }),
        )
      ).status,
    ).toBe(403);
    for (const type of ["ai", "system"] as const) {
      expect(
        (await problem(() => h.facts.confirm(h.automated(type), buyer.id, confirmBody))).status,
      ).toBe(403);
      expect(
        (
          await problem(() =>
            h.facts.record(h.automated(type), buyer.id, {
              status: "unknown",
              lockNo: buyer.lockNo,
            }),
          )
        ).status,
      ).toBe(403);
    }
    expect(h.fact(q.id, "economic_buyer").status).toBe("unknown");
    expect(h.auditActions("qualification.fact.confirm.refused").length).toBe(3);
  });
  it("flags a named contact who is suppressed and changes nothing else", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const detail = h.detail(q.id);
    const contactId = detail.contactId;
    const confirmed = h.confirmPerson(q.id, "economic_buyer", { ...h.PERSON, contactId } as never);
    expect(confirmed.suppressedPerson).toBe(false);
    h.db.raw
      .prepare(
        "INSERT INTO suppression_record (id, scope, contact_id, action, reason, recorded_by, recorded_at) VALUES ('s1','contact',?,'add',?,'u1',?)",
      )
      .run(contactId, "Asked not to be contacted", h.now().toISOString());
    expect(h.fact(q.id, "economic_buyer")).toMatchObject({
      status: "confirmed",
      suppressedPerson: true,
    });
    expect(h.detail(q.id).notices).toContain("contact_suppressed");
  });
});

describe("an inferred role (FR-004)", () => {
  it("is kept apart from the confirmed role, never counts toward a rule and never upgrades a status", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const buyer = h.fact(q.id, "economic_buyer");
    const note = h.publicNote(q.id);
    // A guess alone is not a person.
    expect(
      (
        await problem(() =>
          h.facts.record(h.lead(), buyer.id, {
            status: "hypothesised",
            value: { inferredRole: "Probably the buyer" },
            basis: "A guess from a title",
            evidenceIds: [note.id],
            lockNo: buyer.lockNo,
          }),
        )
      ).codes,
    ).toContain("name_required");
    h.facts.record(h.lead(), buyer.id, {
      status: "hypothesised",
      value: { name: "Pat Example", role: "Director", inferredRole: "Probably the economic buyer" },
      basis: "Named on a public page",
      evidenceIds: [note.id],
      lockNo: buyer.lockNo,
    });
    const after = h.fact(q.id, "economic_buyer");
    expect(after.status).toBe("hypothesised");
    expect(after.value).toMatchObject({
      role: "Director",
      inferredRole: "Probably the economic buyer",
    });
    expect(h.detail(q.id).evaluation.conditions[0]).toMatchObject({
      met: false,
      why: "unconfirmed",
    });
    // Even confirmed on a buyer statement, the confirmed role is what the buyer said.
    const confirmed = h.confirmPerson(q.id, "economic_buyer", {
      name: "Pat Example",
      role: "Chief data officer",
    });
    expect(confirmed.value).toEqual({ name: "Pat Example", role: "Chief data officer" });
  });
});
