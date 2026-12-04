import { ENGAGEMENT_WEIGHTS_VERSION, weightOf, type EngagementKind } from "@gtm/domain";
import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { EngagementHistoryService, EngagementProjector } from "../src/modules/engagement/index.js";
import { qualificationFacts } from "../src/modules/qualification/index.js";
import { noShowsSince, workshopFacts } from "../src/modules/workshops/index.js";
import { buildQualificationHarness } from "../test-support/qualification-harness.js";

// Feature 010 US4 (task T042; quickstart V26, V27): the projector turns the 006, 007 and 008 events of a real
// request, workshop and qualification into one engagement history, through the ports; the backfill (the same
// projector from the start) adds nothing. Webhook and reply events reach the same table directly (US1, US2 tests).

async function scenario() {
  const h = buildQualificationHarness();
  const q = await h.open(1);
  h.confirmFunding(q.id);
  // A second workshop booked and then missed: 007 records the state but emits no event.
  const missed = h.workshops.convert(h.operator(), (await h.linkedIntake(6)).requestId);
  await h.workshops.transition(h.operator(), missed.id, {
    action: "book",
    lockNo: 1,
    scheduledAt: h.now().toISOString(),
  });
  await h.workshops.transition(h.operator(), missed.id, {
    action: "no_show",
    lockNo: h.workshops.get(h.operator(), missed.id).lockNo,
    note: "nobody joined",
  });
  const projector = new EngagementProjector(
    h.db,
    {
      workshops: { of: workshopFacts, noShowsSince },
      qualifications: { of: qualificationFacts },
    },
    h.now,
  );
  return { h, q, projector, history: new EngagementHistoryService(h.db) };
}

const rows = (h: ReturnType<typeof buildQualificationHarness>) =>
  h.db.raw
    .prepare(
      "SELECT account_id, contact_id, kind, category, strength, reliable, weights_version, source_type FROM engagement_event ORDER BY rowid",
    )
    .all() as {
    account_id: string;
    contact_id: string | null;
    kind: EngagementKind;
    category: string;
    strength: number;
    reliable: number;
    weights_version: string;
    source_type: string;
  }[];

describe("one engagement history", () => {
  it("V26: projects each source once, with its category, strength and weights version", async () => {
    const { h, q, projector } = await scenario();
    const r = projector.run();
    expect(r.recorded).toBeGreaterThan(0);
    const events = rows(h);
    const kinds = events.map((e) => e.kind);
    for (const k of ["session_requested", "booked", "attended", "funding_confirmed", "missed"]) {
      expect(kinds, k).toContain(k);
    }
    expect(kinds.filter((k) => k === "attended")).toHaveLength(1);
    expect(kinds.filter((k) => k === "missed")).toHaveLength(1);
    for (const e of events) {
      const w = weightOf(e.kind);
      expect(e).toMatchObject({
        category: w.category,
        strength: w.strength,
        reliable: w.reliable ? 1 : 0,
        weights_version: ENGAGEMENT_WEIGHTS_VERSION,
        source_type: "outbox",
      });
    }
    expect(events.find((e) => e.kind === "funding_confirmed")).toMatchObject({
      account_id: q.accountId,
      contact_id: null,
      category: "human_confirmed_discovery",
    });
    // engagement.recorded once per event, identifiers only.
    const recorded = h.outbox("engagement.recorded");
    expect(recorded).toHaveLength(events.length);
    expect(JSON.stringify(recorded)).not.toMatch(/@|Pat Example|note/);
  });

  it("V27: running again, or the backfill from the start, adds nothing", async () => {
    const { h, projector } = await scenario();
    projector.run();
    const before = rows(h).length;
    expect(projector.run().recorded).toBe(0);
    expect(projector.backfill().recorded).toBe(0);
    expect(rows(h)).toHaveLength(before);
    expect(h.outbox("engagement.recorded")).toHaveLength(before);
    // A later source event is picked up by the next run only.
    h.confirmFunding((await h.open(6)).id);
    expect(projector.run().recorded).toBeGreaterThan(0);
  });

  it("lists an account's and a contact's history newest first, filtered, and needs engagement.read", async () => {
    const { h, q, projector, history } = await scenario();
    projector.run();
    const all = history.ofAccount(h.reader(), q.accountId, {});
    expect(all.weightsVersion).toBe(ENGAGEMENT_WEIGHTS_VERSION);
    const times = all.items.map((i) => i.occurredAt);
    expect([...times].sort().reverse()).toEqual(times);
    const discovery = history.ofAccount(h.reader(), q.accountId, {
      category: "human_confirmed_discovery",
    });
    expect(discovery.items.map((i) => i.kind)).toEqual(["funding_confirmed"]);
    const booked = history.ofAccount(h.reader(), q.accountId, { kind: "booked" }).items;
    expect(booked.length).toBeGreaterThan(0);
    expect(booked.every((i) => i.kind === "booked")).toBe(true);
    const contactId = all.items.find((i) => i.contactId)!.contactId!;
    expect(
      history.ofContact(h.reader(), contactId, {}).items.every((i) => i.contactId === contactId),
    ).toBe(true);
    const denied = () => history.ofAccount({ ...h.reader(), permissions: [] }, q.accountId, {});
    expect(denied).toThrow(HttpError);
    expect(() => history.ofAccount(h.reader(), "nope", {})).toThrow(HttpError);
    expect(() => history.ofAccount(h.reader(), q.accountId, { kind: "made_up" })).toThrow(
      HttpError,
    );
  });
});
