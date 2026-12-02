import { migrate, seedReference, SqliteDatabase } from "@gtm/db";
import { describe, expect, it } from "vitest";
import { loadRequestForWorkshop } from "../src/modules/engagement/index.js";
import { evidenceFor } from "../src/modules/icp/index.js";

// Feature 007 task T019: the read-only exports the workshops module uses. No permission check here: the
// caller checks.
const now = "2026-11-27T10:00:00.000Z";

function fresh() {
  const db = new SqliteDatabase();
  migrate(db);
  db.transaction((tx) => seedReference(tx));
  const run = (sql: string, ...args: (string | number | null)[]) =>
    db.raw.prepare(sql).run(...args);
  run(
    "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES ('a1','Northvale HIE','northvale hie',?,?)",
    now,
    now,
  );
  run("INSERT INTO contact (id, created_at, updated_at) VALUES ('c1',?,?)", now, now);
  const request = (id: string, kind: string, state: string, linked: boolean) =>
    run(
      "INSERT INTO offer_request (id, offer_id, form_slug, kind, state, email_hash, account_id, contact_id, submitted_at) VALUES (?, 'offer-1', 'sender-onboarding-friction-map', ?, ?, 'eh', ?, ?, ?)",
      id,
      kind,
      state,
      linked ? "a1" : null,
      linked ? "c1" : null,
      now,
    );
  return { db, run, request };
}

describe("loadRequestForWorkshop", () => {
  it("returns the request with its typed intake", () => {
    const h = fresh();
    h.request("q1", "intake", "linked", true);
    h.run(
      "INSERT INTO intake_submission (id, request_id, offer_id, kind, schema_version, payload_json, classification, submitted_at) VALUES ('i1','q1','offer-1','offer_1',1,?, 'non_phi', ?)",
      JSON.stringify({ organisationName: "Northvale HIE" }),
      now,
    );
    expect(loadRequestForWorkshop(h.db.raw, "q1")).toEqual({
      state: "linked",
      kind: "intake",
      offerId: "offer-1",
      accountId: "a1",
      contactId: "c1",
      intake: { id: "i1", kind: "offer_1", payload: { organisationName: "Northvale HIE" } },
    });
  });
  it("returns no intake for a request that has none, and null for an unknown request", () => {
    const h = fresh();
    h.request("q2", "working_session", "received", false);
    expect(loadRequestForWorkshop(h.db.raw, "q2")).toMatchObject({
      state: "received",
      kind: "working_session",
      accountId: null,
      contactId: null,
      intake: null,
    });
    expect(loadRequestForWorkshop(h.db.raw, "missing")).toBeNull();
  });
});

describe("evidenceFor", () => {
  it("returns the account's evidence records in the order recorded, with their text", () => {
    const h = fresh();
    const add = (id: string, account: string, status: string, what: string) =>
      h.run(
        "INSERT INTO evidence_reference (id, account_id, topic, what, where_ref, observed_at, recorded_at, status) VALUES (?,?, 'sender_onboarding_friction', ?, 'ref', ?, ?, ?)",
        id,
        account,
        what,
        now,
        now,
        status,
      );
    h.run(
      "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES ('a2','Other','other',?,?)",
      now,
      now,
    );
    add("ev1", "a1", "observed", "Repeated onboarding delays.");
    add("ev2", "a2", "observed", "Another account.");
    add("ev3", "a1", "contradictory", "Onboarding was reported as quick.");
    expect(h.db.transaction((tx) => evidenceFor(tx, "a1"))).toEqual([
      {
        id: "ev1",
        topic: "sender_onboarding_friction",
        status: "observed",
        text: "Repeated onboarding delays.",
      },
      {
        id: "ev3",
        topic: "sender_onboarding_friction",
        status: "contradictory",
        text: "Onboarding was reported as quick.",
      },
    ]);
    expect(evidenceFor(h.db.raw, "nobody")).toEqual([]);
  });
});

describe("qualification read exports (feature 008, task T019)", () => {
  it("reads a workshop for qualification, and null for an unknown one", async () => {
    const { buildWorkshopsHarness } = await import("../test-support/workshops-harness.js");
    const { workshopForQualification, heldWorkshopsForOffer } =
      await import("../src/modules/workshops/index.js");
    const h = buildWorkshopsHarness();
    const held = await h.heldWorkshop(6);
    const view = h.db.transaction((tx) => workshopForQualification(tx, held.id));
    expect(view).toMatchObject({
      id: held.id,
      offerId: "offer-6",
      offerKey: "offer-6",
      state: "held",
      accountId: h.account(6).id,
    });
    expect(view?.sessionDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(h.db.transaction((tx) => workshopForQualification(tx, "nope"))).toBeNull();
    const list = h.db.transaction((tx) => heldWorkshopsForOffer(tx, "offer-6"));
    expect(list.map((w) => w.id)).toEqual([held.id]);
    expect(h.db.transaction((tx) => heldWorkshopsForOffer(tx, "offer-1"))).toEqual([]);
  });
  it("lists only workshops that were held, not requested, cancelled or no-show", async () => {
    const { buildWorkshopsHarness } = await import("../test-support/workshops-harness.js");
    const { heldWorkshopsForOffer } = await import("../src/modules/workshops/index.js");
    const h = buildWorkshopsHarness();
    const requested = h.workshops.convert(h.operator(), (await h.linkedIntake(1)).requestId);
    const cancelled = h.workshops.convert(h.operator(), (await h.linkedIntake(1)).requestId);
    await h.workshops.transition(h.operator(), cancelled.id, {
      action: "cancel",
      lockNo: 1,
      note: "Buyer cancelled",
    });
    const held = await h.heldWorkshop(1);
    const ids = h.db.transaction((tx) => heldWorkshopsForOffer(tx, "offer-1")).map((w) => w.id);
    expect(ids).toEqual([held.id]);
    expect(ids).not.toContain(requested.id);
  });
  it("returns the latest finalised findings with the draft Input Audit scope", async () => {
    const { buildWorkshopsHarness } = await import("../test-support/workshops-harness.js");
    const { finalisedFindings } = await import("../src/modules/workshops/index.js");
    const { offer6Findings } = await import("../test-support/workshop-findings.js");
    const h = buildWorkshopsHarness();
    const held = await h.heldWorkshop(6);
    expect(h.db.transaction((tx) => finalisedFindings(tx, held.id))).toBeNull();
    h.findings.save(h.operator(), held.id, { content: offer6Findings() });
    expect(h.db.transaction((tx) => finalisedFindings(tx, held.id))).toBeNull();
    h.findings.finalise(h.operator(), held.id, {});
    const found = h.db.transaction((tx) => finalisedFindings(tx, held.id));
    expect(found).toMatchObject({ versionNo: 1, kind: "offer_6" });
    expect(found?.inputAuditScope).toEqual({
      useCase: offer6Findings().inputAuditScope.useCase,
      sources: offer6Findings().inputAuditScope.sources,
    });
  });
});
