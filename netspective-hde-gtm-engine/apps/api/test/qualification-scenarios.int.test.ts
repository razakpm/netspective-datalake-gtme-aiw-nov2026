import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildQualificationHarness } from "../test-support/qualification-harness.js";

// Feature 008 task T072 (quickstart V31 to V33; spec SC-001, SC-002): Scenarios A and B from the findings to
// a scope request, and the two named organisations. The harness gives Offer 1 workshops the account
// northvale-hie and Offer 6 workshops riverbend-health; a second Offer 1 workshop plays the part of the
// other named organisation, which is a separate qualification with its own facts.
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
  senders: ["Sender A", "Sender B"],
  useCase: "Onboard senders faster",
  environment: "test environment",
};
const audit = {
  engagementTypeKey: "input_audit",
  formats: ["HL7 v2"],
  sources: ["Source system A"],
  senders: [] as string[],
  useCase: "Readmission risk pilot",
  environment: "non-production, read-only",
};
const hypothesise = (
  h: ReturnType<typeof buildQualificationHarness>,
  qualificationId: string,
  dimension: string,
  value: Record<string, unknown>,
) => {
  const fact = h.fact(qualificationId, dimension);
  h.facts.record(h.lead(), fact.id, {
    status: "hypothesised",
    value,
    basis: "Named on a public page",
    evidenceIds: [h.publicNote(qualificationId).id],
    lockNo: fact.lockNo,
  });
};

describe("Scenario A tail: northvale-hie (V31)", () => {
  it("scopes a Sender Readiness Sprint only when the buyer and the funding path are confirmed", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    expect(h.detail(q.id).suggestedScope).toBeUndefined();
    h.confirmPerson(q.id, "economic_buyer");
    // Funding is only a hypothesis: no request; defer with a reason is the way on.
    hypothesise(h, q.id, "funding_path", { category: "state_program_funds" });
    expect(h.detail(q.id).evaluation.sqlMet).toBe(false);
    expect(
      (await problem(() => h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...sprint })))
        .codes,
    ).toContain("not_sales_qualified");
    h.outcomes.record(h.lead(), q.id, { outcome: "defer", reasonKey: "no_funding_path" });
    // The funding path is confirmed on a call, and the lead records qualified.
    h.confirmFunding(q.id);
    expect(h.detail(q.id).evaluation.sqlMet).toBe(true);
    expect(
      (await problem(() => h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...sprint })))
        .codes,
    ).toEqual(["outcome_blocks"]);
    h.outcomes.record(h.lead(), q.id, {
      outcome: "qualified",
      changeReason: "Funding is confirmed",
    });
    const created = h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...sprint });
    expect(created).toMatchObject({
      state: "requested",
      engagementTypeKey: "sender_readiness_sprint",
    });
    expect(h.outbox("scope.requested")).toHaveLength(1);
    expect(h.outbox("economic_buyer.identified")).toHaveLength(1);
    expect(h.outbox("funding_path.confirmed")).toHaveLength(1);
    expect(h.auditActions("scope_request.create").length).toBe(1);
  });
});

describe("Scenario B tail: riverbend-health (V32)", () => {
  it("scopes an Input Audit, prefilled from the draft scope, only when the pilot owner, buyer and budget owner are confirmed", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(6);
    h.confirmPerson(q.id, "owner");
    h.confirmPerson(q.id, "economic_buyer");
    hypothesise(h, q.id, "budget_owner", { name: "Robin Example", role: "Data office lead" });
    const detail = h.detail(q.id);
    expect(detail.evaluation.conditions.map((c) => `${c.key}:${c.met}`)).toEqual([
      "pilot_owner_named_confirmed:true",
      "economic_buyer_named_confirmed:true",
      "budget_owner_named_confirmed:false",
    ]);
    expect(
      (await problem(() => h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...audit })))
        .codes,
    ).toContain("not_sales_qualified");
    h.confirmPerson(q.id, "budget_owner", { name: "Robin Example", role: "Data office lead" });
    const ready = h.detail(q.id);
    expect(ready.evaluation.sqlMet).toBe(true);
    expect(ready.suggestedScope).toMatchObject({
      useCase: expect.any(String),
      sources: expect.any(Array),
    });
    const created = h.scopeRequests.create(h.lead(), {
      qualificationId: q.id,
      ...audit,
      useCase: ready.suggestedScope!.useCase,
      sources: ready.suggestedScope!.sources,
    });
    expect(created.engagementTypeKey).toBe("input_audit");
    expect(created.revisions[0]?.sources.length).toBeLessThanOrEqual(2);
  });
});

describe("the two named organisations (V33; SC-002)", () => {
  it("never lets metro-health-partners reach sales-qualified, record qualified or get a scope request, and lets coastal-hie", async () => {
    const h = buildQualificationHarness();
    // metro-health-partners: a confirmed problem and a confirmed funding path, but no economic buyer named.
    const metro = await h.open(1);
    const statement = h.qualifications.addProblemStatement(h.lead(), metro.id, {
      statement: "Onboarding a new sender takes weeks of back and forth",
    });
    const problemFact = h.fact(metro.id, "problem");
    h.facts.confirm(h.lead(), problemFact.id, {
      source: "workshop",
      occurredOn: h.today(),
      evidenceIds: [h.buyerNote(metro.id).id],
      value: { problemStatementId: statement.id },
      lockNo: problemFact.lockNo,
    });
    h.confirmFunding(metro.id);
    expect(h.detail(metro.id).evaluation).toMatchObject({ sqlMet: false, never: false });
    expect(h.detail(metro.id).evaluation.conditions[0]).toMatchObject({
      met: false,
      why: "missing",
    });
    expect(
      (await problem(() => h.outcomes.record(h.lead(), metro.id, { outcome: "qualified" }))).codes,
    ).toEqual(["not_sales_qualified"]);
    expect(
      (
        await problem(() =>
          h.scopeRequests.create(h.lead(), { qualificationId: metro.id, ...sprint }),
        )
      ).codes,
    ).toContain("not_sales_qualified");
    expect(h.scopeRequests.list(h.lead(), { qualificationId: metro.id })).toEqual([]);

    // coastal-hie: a strong problem, a confirmed funding path and a named buyer on a buyer-side statement.
    const coastal = await h.open(1);
    h.confirmPerson(coastal.id, "economic_buyer");
    h.confirmFunding(coastal.id);
    expect(h.detail(coastal.id).evaluation.sqlMet).toBe(true);
    h.outcomes.record(h.lead(), coastal.id, { outcome: "qualified" });
    expect(h.scopeRequests.create(h.lead(), { qualificationId: coastal.id, ...sprint }).state).toBe(
      "requested",
    );
  });
  it("audits every change on the way, with who, when, before and after and no names or text", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    h.confirmPerson(q.id, "economic_buyer");
    h.confirmFunding(q.id);
    h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...sprint });
    const rows = h.db.raw
      .prepare(
        "SELECT action, actor_id, occurred_at, before_summary, after_summary FROM audit_event WHERE action LIKE 'qualification.%' OR action LIKE 'scope_request.%'",
      )
      .all() as {
      action: string;
      actor_id: string;
      occurred_at: string;
      before_summary: string | null;
      after_summary: string | null;
    }[];
    expect(rows.length).toBeGreaterThan(5);
    for (const r of rows) {
      expect(r.actor_id).toBe("lead-1");
      expect(r.occurred_at).toBeTruthy();
    }
    expect(JSON.stringify(rows)).not.toContain("Pat Example");
    const facts = rows.filter((r) => r.action === "qualification.fact.confirm");
    expect(facts.every((r) => r.before_summary !== null && r.after_summary !== null)).toBe(true);
  });
});
