import { describe, expect, it } from "vitest";
import { currentFit } from "../src/modules/icp/index.js";
import { hypothesisExists, hypothesisSource } from "../src/modules/hypotheses/index.js";
import {
  deliveryEffortOf,
  hasFinalisedFindings,
  heldWorkshopsInWindow,
  latestFinalisedDelaySources,
  workshopSource,
  workshopsOfAccount,
} from "../src/modules/workshops/index.js";
import {
  factVersions,
  isBuyerSideEvidence,
  qualificationSource,
  qualificationsOfAccount,
  scopingCallsOfAccount,
} from "../src/modules/qualification/index.js";
import { campaignOfMessage, messagesSentTo } from "../src/modules/campaigns/index.js";
import { offerKeyById, offerKeys } from "../src/modules/offers/index.js";
import { replyResponseTimes } from "../src/modules/engagement/index.js";
import { approvedSignalsBefore, isBuyerConfirmedSignal } from "../src/modules/signals/index.js";
import { aiCostByAccount } from "../src/modules/providers/index.js";
import { buildQualificationHarness } from "../test-support/qualification-harness.js";

// Feature 012 task T012 (research R-01, R-07, R-08): the read-only exports the pipeline and analytics modules use.
describe("pipeline source reads", () => {
  it("reads workshops by id, account and offer, with held sessions in a window", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(1);
    const src = workshopSource(h.db.raw, q.workshop.id)!;
    expect(src).toMatchObject({
      id: q.workshop.id,
      accountId: q.accountId,
      offerKey: "offer-1",
      state: "findings_recorded",
    });
    expect(workshopSource(h.db.raw, "missing")).toBeNull();
    expect(workshopsOfAccount(h.db.raw, q.accountId).map((w) => w.id)).toEqual([q.workshop.id]);
    expect(workshopsOfAccount(h.db.raw, q.accountId, "offer-6")).toEqual([]);
    const day = src.sessionDate as string;
    expect(heldWorkshopsInWindow(h.db.raw, "offer-1", day, day).map((w) => w.id)).toEqual([
      q.workshop.id,
    ]);
    expect(heldWorkshopsInWindow(h.db.raw, "offer-6", day, day)).toEqual([]);
    expect(heldWorkshopsInWindow(h.db.raw, "offer-1", "2000-01-01", "2000-01-02")).toEqual([]);
  });
  it("reads finalised delay sources, and null when none are finalised", async () => {
    const h = buildQualificationHarness();
    const held = await h.heldWorkshop(1);
    expect(latestFinalisedDelaySources(h.db.raw, held.id)).toBeNull();
    expect(hasFinalisedFindings(h.db.raw, held.id)).toBe(false);
    const q = await h.open(1);
    const sources = latestFinalisedDelaySources(h.db.raw, q.workshop.id);
    expect(sources?.length).toBeGreaterThan(0);
    expect(sources?.[0]).toEqual({
      description: expect.any(String),
      ownerClass: expect.anything(),
      confirmation: expect.any(String),
    });
    expect(hasFinalisedFindings(h.db.raw, q.workshop.id)).toBe(true);
  });
  it("reads delivery effort once recorded", async () => {
    const h = buildQualificationHarness();
    const held = await h.heldWorkshop(1);
    expect(deliveryEffortOf(h.db.raw, held.id)).toBeNull();
    h.db.raw
      .prepare(
        "INSERT INTO delivery_effort (id, workshop_id, prep_hours, session_hours, people, recorded_by, recorded_at) VALUES (?,?,?,?,?,?,?)",
      )
      .run("de1", held.id, 2, 1.5, 2, "u1", h.now().toISOString());
    expect(deliveryEffortOf(h.db.raw, held.id)).toEqual({
      prepHours: 2,
      sessionHours: 1.5,
      people: 2,
    });
  });
  it("reads qualification sources, fact versions, calls and evidence", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(6);
    expect(qualificationSource(h.db.raw, q.id)).toMatchObject({ id: q.id, accountId: q.accountId });
    expect(qualificationSource(h.db.raw, "missing")).toBeNull();
    expect(factVersions(h.db.raw, q.id).length).toBeGreaterThan(0);
    expect(qualificationsOfAccount(h.db.raw, q.accountId)[0]?.id).toBe(q.id);
    expect(scopingCallsOfAccount(h.db.raw, q.accountId)).toEqual([]);
    const call = h.scoping.recordCall(h.lead(), q.id, {
      calledOn: "2026-11-19",
      attendees: "Lead, buyer lead",
    });
    expect(scopingCallsOfAccount(h.db.raw, q.accountId)).toEqual([
      expect.objectContaining({ id: call.id, qualificationId: q.id, calledOn: "2026-11-19" }),
    ]);
    const note = h.buyerNote(q.id);
    expect(isBuyerSideEvidence(h.db.raw, note.id)).toBe(true);
    expect(isBuyerSideEvidence(h.db.raw, h.publicNote(q.id).id)).toBe(false);
    expect(isBuyerSideEvidence(h.db.raw, "missing")).toBeNull();
  });
  it("reads hypotheses, offers, fit, signals, cost and replies without writing anything", async () => {
    const h = buildQualificationHarness();
    expect(hypothesisExists(h.db.raw, "missing")).toBe(false);
    expect(hypothesisSource(h.db.raw, "missing")).toBeNull();
    expect(offerKeys(h.db.raw).map((o) => o.id)).toContain("offer-1");
    const offer1 = offerKeys(h.db.raw).find((o) => o.id === "offer-1")!;
    expect(offerKeyById(h.db.raw, offer1.id)).toBe("offer-1");
    expect(offerKeyById(h.db.raw, "missing")).toBeNull();
    const q = await h.open(1);
    expect(currentFit(h.db.raw, q.accountId)).toHaveProperty("fit");
    expect(approvedSignalsBefore(h.db.raw, q.accountId, "2000-01-01T00:00:00.000Z")).toEqual([]);
    expect(isBuyerConfirmedSignal(h.db.raw, "missing")).toBeNull();
    expect(
      aiCostByAccount(h.db.raw, "2000-01-01T00:00:00.000Z", "2100-01-01T00:00:00.000Z"),
    ).toEqual(expect.any(Array));
    expect(
      replyResponseTimes(h.db.raw, "2000-01-01T00:00:00.000Z", "2100-01-01T00:00:00.000Z"),
    ).toEqual([]);
    expect(messagesSentTo(h.db.raw, [], "2000-01-01", "2100-01-01")).toEqual([]);
    expect(campaignOfMessage(h.db.raw, "missing")).toBeNull();
  });
});
