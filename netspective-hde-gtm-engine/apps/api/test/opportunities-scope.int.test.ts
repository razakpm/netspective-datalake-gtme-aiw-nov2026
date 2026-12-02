import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildQualificationHarness } from "../test-support/qualification-harness.js";

// Feature 008 task T040 (quickstart V21 to V24, V33 part; spec FR-020 to FR-024).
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
// A revision body carries the scope, not the engagement type.
const content = Object.fromEntries(
  Object.entries(sprint).filter(([key]) => key !== "engagementTypeKey"),
) as Omit<typeof sprint, "engagementTypeKey">;
const audit = {
  engagementTypeKey: "input_audit",
  formats: ["HL7 v2"],
  sources: ["Source system A"],
  senders: [] as string[],
  useCase: "Readmission risk pilot",
  environment: "non-production, read-only",
};

async function salesQualified(h: ReturnType<typeof buildQualificationHarness>, offer: 1 | 6) {
  const q = await h.open(offer);
  h.confirmPerson(q.id, "economic_buyer");
  if (offer === 1) h.confirmFunding(q.id);
  else {
    h.confirmPerson(q.id, "owner");
    h.confirmPerson(q.id, "budget_owner");
  }
  return q;
}

describe("refusal (V21)", () => {
  it("refuses a scope request for a qualification that is not sales-qualified, listing the unmet conditions", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    h.confirmPerson(q.id, "economic_buyer");
    const refused = await problem(() =>
      h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...sprint }),
    );
    expect(refused.status).toBe(422);
    expect(refused.codes).toEqual(["not_sales_qualified", "funding_confirmed_in_session"]);
    expect(h.scopeRequests.list(h.lead())).toEqual([]);
  });
  it("refuses an Input Audit for an Offer 1 workshop and a Sprint for an Offer 6 workshop", async () => {
    const h = buildQualificationHarness();
    const one = await salesQualified(h, 1);
    expect(
      (await problem(() => h.scopeRequests.create(h.lead(), { qualificationId: one.id, ...audit })))
        .codes,
    ).toContain("engagement_type_mismatch");
    const six = await salesQualified(h, 6);
    expect(
      (
        await problem(() =>
          h.scopeRequests.create(h.lead(), { qualificationId: six.id, ...sprint }),
        )
      ).codes,
    ).toContain("engagement_type_mismatch");
  });
  it("refuses an unknown qualification and an unknown engagement type", async () => {
    const h = buildQualificationHarness();
    expect(
      (
        await problem(() =>
          h.scopeRequests.create(h.lead(), { qualificationId: "nope", ...sprint }),
        )
      ).status,
    ).toBe(404);
    const q = await salesQualified(h, 1);
    expect(
      (
        await problem(() =>
          h.scopeRequests.create(h.lead(), {
            qualificationId: q.id,
            ...sprint,
            engagementTypeKey: "free_audit",
          }),
        )
      ).codes,
    ).toEqual(["engagement_type_unknown"]);
  });
  it("refuses an inactive engagement type", async () => {
    const h = buildQualificationHarness();
    const q = await salesQualified(h, 1);
    h.db.raw
      .prepare(
        "UPDATE paid_engagement_type SET status = 'inactive' WHERE key = 'sender_readiness_sprint'",
      )
      .run();
    expect(
      (await problem(() => h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...sprint })))
        .codes,
    ).toEqual(["engagement_type_inactive"]);
  });
});

describe("creation (V22)", () => {
  it("creates a Sender Readiness Sprint request that links the evaluation it relied on and sends nothing", async () => {
    const h = buildQualificationHarness();
    const q = await salesQualified(h, 1);
    const created = h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...sprint });
    expect(created).toMatchObject({
      state: "requested",
      supported: true,
      notice: null,
      currentRevisionNo: 1,
      engagementTypeKey: "sender_readiness_sprint",
      offerId: "offer-1",
    });
    expect(created.revisions[0]).toMatchObject({
      formats: ["HL7 v2"],
      useCase: "Onboard senders faster",
    });
    const revision = h.db.raw.prepare("SELECT evaluation_id FROM scope_request_revision").get() as {
      evaluation_id: string;
    };
    const latest = h.db.raw
      .prepare(
        "SELECT id, sql_met FROM qualification_evaluation WHERE qualification_id = ? ORDER BY rowid DESC LIMIT 1",
      )
      .get(q.id) as { id: string; sql_met: number };
    expect(revision.evaluation_id).toBe(latest.id);
    expect(latest.sql_met).toBe(1);
    expect(h.outbox("scope.requested")).toHaveLength(1);
    expect(h.outbox("scope.requested")[0]?.payload).toEqual({
      scope_request_id: created.id,
      qualification_id: q.id,
      offer_id: "offer-1",
      engagement_type_key: "sender_readiness_sprint",
    });
    expect(h.auditActions("scope_request.create").map((a) => a.outcome)).toEqual(["success"]);
  });
  it("creates an Input Audit request for an Offer 6 workshop, whose detail suggests the draft scope", async () => {
    const h = buildQualificationHarness();
    const q = await salesQualified(h, 6);
    const detail = h.detail(q.id);
    expect(detail.suggestedScope).toMatchObject({
      useCase: expect.any(String),
      sources: expect.any(Array),
    });
    const created = h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...audit });
    expect(created.engagementTypeKey).toBe("input_audit");
    expect(h.detail(q.id).suggestedScope).toBeDefined();
  });
  it("applies the Input Audit limits: one use case, one or two sources", async () => {
    const h = buildQualificationHarness();
    const q = await salesQualified(h, 6);
    const create = (over: Record<string, unknown>) =>
      h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...audit, ...over });
    expect((await problem(() => create({ sources: ["A a", "B b", "C c"] }))).codes).toContain(
      "sources_limit",
    );
    expect((await problem(() => create({ useCase: ["One case", "Two case"] }))).codes).toContain(
      "use_case_limit",
    );
    expect((await problem(() => create({ useCase: undefined }))).codes).toContain("use_case_limit");
  });
});

describe("what a request may not say (V23)", () => {
  it("refuses a price, staffing, service level, warranty, a link as an environment, and patient-like text", async () => {
    const h = buildQualificationHarness();
    const q = await salesQualified(h, 1);
    const create = (over: Record<string, unknown>) =>
      h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...sprint, ...over });
    for (const [over, code] of [
      [{ useCase: "A fixed fee of $20,000" }, "price_stated"],
      [{ useCase: "Staffed with two engineers" }, "staffing_stated"],
      [{ useCase: "With a 99.9% SLA" }, "service_level_stated"],
      [{ useCase: "Includes a warranty" }, "warranty_stated"],
      [{ useCase: "We guarantee delivery" }, "guarantee_stated"],
      [{ environment: "https://intake.example.org" }, "environment_not_accepted"],
      [{ amount: 100 }, "unknown_field"],
      [{ price: "free" }, "unknown_field"],
    ] as const) {
      expect((await problem(() => create(over))).codes, JSON.stringify(over)).toContain(code);
    }
    const phi = await problem(() =>
      create({ useCase: "Patient: Jordan Testcase, MRN: 00123456, admitted." }),
    );
    expect(phi.codes).toContain("phi_guard");
    expect(h.scopeRequests.list(h.lead())).toEqual([]);
    const columns = h.db.raw.prepare("PRAGMA table_info(scope_request_revision)").all() as {
      name: string;
    }[];
    expect(columns.map((c) => c.name).join(" ")).not.toMatch(/price|fee|staff|sla|warranty|amount/);
  });
});

describe("revise and withdraw (V24)", () => {
  it("allows one open request, revises with a reason, flags when the buyer drops, and allows a new request after a withdrawal", async () => {
    const h = buildQualificationHarness();
    const q = await salesQualified(h, 1);
    const created = h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...sprint });
    expect(
      (await problem(() => h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...sprint })))
        .codes,
    ).toContain("scope_request_open");
    const revised = h.scopeRequests.revise(h.lead(), created.id, {
      ...content,
      sources: ["Source system A", "Source system B"],
      changeReason: "A second source was added",
      lockNo: created.lockNo,
    });
    expect(revised).toMatchObject({ currentRevisionNo: 2, lockNo: 2 });
    expect(revised.revisions.map((r) => r.changeReason)).toEqual([
      null,
      "A second source was added",
    ]);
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
    ).toEqual(["stale_version"]);

    // The buyer is replaced and only hypothesised: the request is no longer supported.
    const buyer = h.fact(q.id, "economic_buyer");
    const evidence = h.buyerNote(q.id);
    h.facts.record(h.lead(), buyer.id, {
      status: "hypothesised",
      value: { name: "Sam Example", role: "Chief financial officer" },
      basis: "A different buyer was named",
      evidenceIds: [evidence.id],
      changeReason: "A different buyer was named",
      lockNo: buyer.lockNo,
    });
    const flagged = h.scopeRequests.get(h.lead(), created.id);
    expect(flagged).toMatchObject({
      supported: false,
      notice: "no_longer_supported",
      state: "requested",
    });
    expect(
      (
        await problem(() =>
          h.scopeRequests.revise(h.lead(), created.id, {
            ...content,
            changeReason: "Once more",
            lockNo: flagged.lockNo,
          }),
        )
      ).codes,
    ).toEqual(["not_supported"]);
    const withdrawn = h.scopeRequests.withdraw(h.lead(), created.id, {
      reason: "The buyer changed",
      lockNo: flagged.lockNo,
    });
    expect(withdrawn).toMatchObject({ state: "withdrawn", withdrawReason: "The buyer changed" });
    expect(
      (
        await problem(() =>
          h.scopeRequests.withdraw(h.lead(), created.id, {
            reason: "Again please",
            lockNo: withdrawn.lockNo,
          }),
        )
      ).codes,
    ).toEqual(["withdrawn"]);
    expect(
      (
        await problem(() =>
          h.scopeRequests.revise(h.lead(), created.id, {
            ...content,
            changeReason: "Late",
            lockNo: withdrawn.lockNo,
          }),
        )
      ).codes,
    ).toEqual(["withdrawn"]);
    // Confirm the buyer again; a new request can follow the withdrawn one.
    h.confirmPerson(q.id, "economic_buyer");
    expect(h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...sprint }).state).toBe(
      "requested",
    );
    expect(h.scopeRequests.list(h.lead(), { qualificationId: q.id })).toHaveLength(2);
  });
  it("needs the scope.requests.edit right; an operator can read only", async () => {
    const h = buildQualificationHarness();
    const q = await salesQualified(h, 1);
    expect(
      (
        await problem(() =>
          h.scopeRequests.create(h.operator(), { qualificationId: q.id, ...sprint }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await problem(() =>
          h.scopeRequests.create(h.automated("ai"), { qualificationId: q.id, ...sprint }),
        )
      ).status,
    ).toBe(403);
    h.scopeRequests.create(h.lead(), { qualificationId: q.id, ...sprint });
    expect(h.scopeRequests.list(h.operator())).toHaveLength(1);
  });
});
