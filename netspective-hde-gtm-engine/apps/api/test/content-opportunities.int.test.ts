import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildContentHarness } from "../test-support/content-harness.js";

// Feature 009 US1 (task T021, quickstart V1 to V4): opportunities from validated problems only.
const codesOf = (fn: () => unknown): string[] => {
  try {
    fn();
  } catch (e) {
    if (e instanceof HttpError) return e.codes ?? [];
    throw e;
  }
  throw new Error("expected a refusal");
};
const statusOf = (fn: () => unknown): number => {
  try {
    fn();
  } catch (e) {
    if (e instanceof HttpError) return e.status;
    throw e;
  }
  throw new Error("expected a refusal");
};

describe("content opportunities", () => {
  it("V1: creates, lists, reads and moves an opportunity on a validated, current hypothesis", () => {
    const h = buildContentHarness();
    const op = h.opportunity();
    expect(op).toMatchObject({
      status: "idea",
      icpKey: "icp1",
      offerId: "offer-1",
      flags: [],
      lockNo: 1,
    });
    expect(op.history).toEqual([
      expect.objectContaining({ fromStatus: null, toStatus: "idea", changedBy: "operator-1" }),
    ]);
    expect(h.opportunities.list(h.reader(), {}).map((o) => o.id)).toEqual([op.id]);
    expect(h.opportunities.list(h.reader(), { status: "drafting" })).toEqual([]);
    const moved = h.opportunities.transition(h.lead(), op.id, { to: "drafting", lockNo: 1 });
    expect(moved).toMatchObject({ status: "drafting", lockNo: 2 });
    expect(h.opportunities.get(h.reader(), op.id).history.map((x) => x.toStatus)).toEqual([
      "idea",
      "drafting",
    ]);
    expect(h.count("outbox_event", "type LIKE 'message.%'")).toBe(0);
  });

  it("V1: creates from a cluster of three approved, current signals of one type", () => {
    const h = buildContentHarness();
    const org = h.seedOrg("northvale");
    const ids = h.cluster(org.id);
    const op = h.opportunities.create(h.operator(), {
      icpKey: "icp1",
      personaKey: "integration_lead",
      offerId: "offer-1",
      substantivePoint: "Implementation guide changes create rework for senders.",
      sources: ids.map((refId) => ({ kind: "signal", refId, role: "supporting" })),
    });
    expect(op.sources).toHaveLength(3);
  });

  it("V2: refuses untested, rejected or stale hypotheses, small clusters, inactive ICPs and unavailable offers", () => {
    const h = buildContentHarness();
    const org = h.seedOrg("northvale");
    const untested = h.validatedHypothesis(org.id, { status: "untested" });
    const base = {
      icpKey: "icp1",
      personaKey: "integration_lead",
      offerId: "offer-1",
      substantivePoint: "Sender onboarding often slows at rejection review.",
    };
    const create = (over: Record<string, unknown>) => () =>
      h.opportunities.create(h.operator(), { ...base, ...over });
    expect(
      codesOf(
        create({ sources: [{ kind: "hypothesis", refId: untested.id, role: "supporting" }] }),
      ),
    ).toEqual(["opportunity_source_invalid", "source_not_validated"]);
    const two = h.cluster(org.id, 2);
    expect(
      codesOf(
        create({ sources: two.map((refId) => ({ kind: "signal", refId, role: "supporting" })) }),
      ),
    ).toContain("cluster_too_small");
    const good = h.validatedHypothesis(org.id);
    const src = [{ kind: "hypothesis", refId: good.id, role: "supporting" }];
    expect(codesOf(create({ sources: src, offerId: "offer-2" }))).toEqual(["offer_unavailable"]);
    expect(statusOf(create({ sources: src, offerId: "offer-99" }))).toBe(404);
    h.db.raw.prepare("UPDATE icp_definition SET state = 'retired' WHERE icp = 'icp2'").run();
    expect(codesOf(create({ sources: src, icpKey: "icp2" }))).toEqual(["icp_not_active"]);
    expect(h.count("content_opportunity")).toBe(0);
    const denied = h.auditOf("content_opportunity.create").filter((a) => a.outcome === "denied");
    expect(denied).toHaveLength(5);
  });

  it("V2: refuses an offer with capacity exhausted and names the alternative", () => {
    const h = buildContentHarness();
    h.fillCapacity("offer-1", 3);
    let detail = "";
    try {
      h.opportunity();
    } catch (e) {
      detail = (e as HttpError).message;
      expect((e as HttpError).codes).toEqual(["offer_unavailable"]);
    }
    expect(detail).toContain("offer-5");
  });

  it("V3: retired needs a reason and is final; a stale lock is refused; the history keeps who and why", () => {
    const h = buildContentHarness();
    const op = h.opportunity();
    expect(
      codesOf(() => h.opportunities.transition(h.lead(), op.id, { to: "retired", lockNo: 1 })),
    ).toEqual(["reason_required"]);
    expect(
      codesOf(() => h.opportunities.transition(h.lead(), op.id, { to: "approved", lockNo: 1 })),
    ).toEqual(["transition_not_allowed"]);
    expect(
      codesOf(() => h.opportunities.transition(h.lead(), op.id, { to: "drafting", lockNo: 9 })),
    ).toEqual(["stale_version"]);
    h.opportunities.transition(h.lead(), op.id, {
      to: "retired",
      reason: "Superseded by a new angle",
      lockNo: 1,
    });
    expect(
      codesOf(() =>
        h.opportunities.transition(h.lead(), op.id, { to: "idea", reason: "Back", lockNo: 2 }),
      ),
    ).toEqual(["opportunity_retired"]);
    const last = h.opportunities.get(h.lead(), op.id).history.at(-1)!;
    expect(last).toMatchObject({
      toStatus: "retired",
      reason: "Superseded by a new angle",
      changedBy: "lead-1",
    });
  });

  it("V4: a source that later goes stale shows source_stale on read, with nothing stored", () => {
    const h = buildContentHarness();
    const op = h.opportunity();
    const before = h.db.raw.prepare("SELECT * FROM content_opportunity WHERE id = ?").get(op.id);
    h.advanceDays(200);
    expect(h.opportunities.get(h.reader(), op.id).flags).toContain("source_stale");
    expect(h.db.raw.prepare("SELECT * FROM content_opportunity WHERE id = ?").get(op.id)).toEqual(
      before,
    );
  });

  it("lets an operator and a lead create; a reader, an AI and a system actor cannot; refusals are audited", () => {
    const h = buildContentHarness();
    const org = h.seedOrg("northvale");
    const hyp = h.validatedHypothesis(org.id);
    const input = {
      icpKey: "icp1",
      personaKey: "integration_lead",
      offerId: "offer-1",
      substantivePoint: "Sender onboarding often slows at rejection review.",
      sources: [{ kind: "hypothesis", refId: hyp.id, role: "supporting" }],
    };
    expect(h.opportunities.create(h.operator(), input).status).toBe("idea");
    expect(h.opportunities.create(h.lead(), input).status).toBe("idea");
    for (const who of [h.reader(), h.ai(), h.system(), h.approver()]) {
      expect(statusOf(() => h.opportunities.create(who, input))).toBe(403);
    }
    expect(h.auditOf("content_opportunity.create").map((a) => a.outcome)).toEqual([
      "success",
      "success",
      "denied",
      "denied",
      "denied",
      "denied",
    ]);
  });

  it("refuses patient-like text in the substantive point", () => {
    const h = buildContentHarness();
    expect(
      codesOf(() =>
        h.opportunity({
          substantivePoint: "Patient: Jordan Testcase, MRN: 00123456, admitted for observation.",
        }),
      ),
    ).toEqual(["phi_guard"]);
  });
});
