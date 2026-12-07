import { describe, expect, it } from "vitest";
import { buildQualificationHarness } from "../test-support/qualification-harness.js";

// Feature 012 task T010 (research R-13): the two identifier-only events added to owning modules, written in the
// same transaction as the change they announce.
describe("scoping_call.recorded", () => {
  it("is published with the scoping call, identifiers only", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(6);
    const call = h.scoping.recordCall(h.lead(), q.id, {
      calledOn: "2026-11-19",
      attendees: "Lead, buyer lead",
    });
    const events = h.outbox("scoping_call.recorded").map((e) => e.payload);
    expect(events).toEqual([
      {
        scoping_call_id: call.id,
        qualification_id: q.id,
        account_id: (
          h.db.raw.prepare("SELECT account_id FROM qualification WHERE id = ?").get(q.id) as {
            account_id: string;
          }
        ).account_id,
      },
    ]);
  });
  it("is not published when the call is refused, and no message is sent", async () => {
    const h = buildQualificationHarness();
    const q = await h.open(6);
    await expect(
      Promise.resolve().then(() =>
        h.scoping.recordCall(h.lead(), q.id, { calledOn: "2026-12-31", attendees: "Lead" }),
      ),
    ).rejects.toBeTruthy();
    expect(h.outbox("scoping_call.recorded")).toEqual([]);
    expect(h.outbox("message.sent")).toEqual([]);
  });
});

describe("workshop.no_show", () => {
  it("is published when a booked workshop moves to no_show, and only then", async () => {
    const h = buildQualificationHarness();
    const made = h.workshops.convert(h.operator(), (await h.linkedIntake(1)).requestId);
    await h.workshops.transition(h.operator(), made.id, {
      action: "book",
      lockNo: 1,
      scheduledAt: h.now().toISOString(),
    });
    expect(h.outbox("workshop.no_show")).toEqual([]);
    h.advance(1000);
    await h.workshops.transition(h.operator(), made.id, {
      action: "no_show",
      lockNo: 2,
      note: "The buyer did not join.",
    });
    const accountId = (
      h.db.raw.prepare("SELECT account_id FROM workshop WHERE id = ?").get(made.id) as {
        account_id: string;
      }
    ).account_id;
    expect(h.outbox("workshop.no_show").map((e) => e.payload)).toEqual([
      { workshop_id: made.id, account_id: accountId },
    ]);
  });
});
