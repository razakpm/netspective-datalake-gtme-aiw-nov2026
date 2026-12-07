import { describe, expect, it } from "vitest";
import { countCriteria } from "../../src/experiments/index.js";
import { goodDelay, heldSessions, session, snapshot } from "./snapshot.js";

// Feature 012 (FR-013, research R-07): counting is pure, over a typed snapshot, and counts per held session.
describe("countCriteria: sessions held", () => {
  it("counts held, findings-recorded and closed Offer 1 sessions with a date in the window", () => {
    const c = countCriteria(
      snapshot({
        sessions: [
          session("1", { state: "held" }),
          session("2", { state: "findings_recorded" }),
          session("3", { state: "closed" }),
          session("4", { state: "cancelled" }),
          session("5", { state: "no_show" }),
          session("6", { state: "booked" }),
          session("7", { state: "requested" }),
        ],
      }),
    );
    expect(c.sessionsHeld).toEqual({ count: 3, ids: ["w-1", "w-2", "w-3"] });
    // Booked sessions count toward the session target as well as held ones.
    expect(c.sessionsBooked).toEqual({ count: 4, ids: ["w-1", "w-2", "w-3", "w-6"] });
  });
  it("shows sessions outside the window but does not count them", () => {
    const c = countCriteria(
      snapshot({
        sessions: [
          session("1", { sessionDate: "2026-11-30" }),
          session("2", { sessionDate: "2026-12-15" }),
          session("3", { sessionDate: "2026-12-01" }),
          session("4", { sessionDate: "2026-12-14" }),
          session("5", { sessionDate: null }),
        ],
      }),
    );
    expect(c.sessionsHeld.ids).toEqual(["w-3", "w-4"]);
    expect(c.outsideWindow).toEqual(["w-1", "w-2", "w-5"]);
  });
});

describe("countCriteria: delay and owner (per held session)", () => {
  it("counts a held session whose findings have a described, owned, confirmed delay", () => {
    const c = countCriteria(
      snapshot({
        sessions: [
          session("1"),
          session("2", {
            delaySources: [{ description: "x", ownerClass: null, confirmation: "confirmed" }],
          }),
          session("3", {
            delaySources: [
              { description: "x", ownerClass: "sender", confirmation: "hypothesised" },
            ],
          }),
          session("4", {
            delaySources: [{ description: "  ", ownerClass: "sender", confirmation: "confirmed" }],
          }),
          session("5", {
            delaySources: [
              { description: "x", ownerClass: "sender", confirmation: "confirmed" },
              ...goodDelay,
            ],
          }),
          session("6", { delaySources: [] }),
        ],
      }),
    );
    expect(c.delayAndOwner.ids).toEqual(["w-1", "w-5"]);
    expect(c.delayAndOwner.count).toBe(2);
    expect(c.delayAndOwner.incompleteIds).toEqual([]);
  });
  it("lists held sessions with no finalised findings as missing records", () => {
    const c = countCriteria(
      snapshot({
        sessions: [
          session("1"),
          session("2", { delaySources: null }),
          session("3", { delaySources: null, state: "cancelled" }),
        ],
      }),
    );
    expect(c.delayAndOwner.count).toBe(1);
    expect(c.delayAndOwner.incompleteIds).toEqual(["w-2"]);
  });
  it("does not count a session outside the window as missing", () => {
    const c = countCriteria(
      snapshot({ sessions: [session("1", { delaySources: null, sessionDate: "2026-11-01" })] }),
    );
    expect(c.delayAndOwner.incompleteIds).toEqual([]);
  });
});

describe("countCriteria: agreement to scoping and funding path (distinct accounts)", () => {
  it("counts an account with a scoping record on or after its held session and up to the window end", () => {
    const base = heldSessions(4);
    const c = countCriteria({
      ...base,
      accounts: [
        { accountId: "a-1", scopingDates: ["2026-12-03"], fundingStatus: "none" }, // before session 2026-12-02? session is 12-02: on/after 12-03 ok
        { accountId: "a-2", scopingDates: ["2026-12-02"], fundingStatus: "none" }, // before its session (12-03): not counted
        { accountId: "a-3", scopingDates: ["2026-12-15"], fundingStatus: "none" }, // after the window end: not counted
        { accountId: "a-4", scopingDates: ["2026-12-05", "2026-12-06"], fundingStatus: "none" },
      ],
    });
    expect(c.agreeToScoping.ids).toEqual(["a-1", "a-4"]);
    expect(c.agreeToScoping.count).toBe(2);
  });
  it("counts a scoping record on the same day as the session", () => {
    const base = heldSessions(1);
    const c = countCriteria({
      ...base,
      accounts: [{ accountId: "a-1", scopingDates: ["2026-12-02"], fundingStatus: "none" }],
    });
    expect(c.agreeToScoping.count).toBe(1);
  });
  it("counts an account once however many records it has, and ignores accounts without a held session", () => {
    const base = snapshot({
      sessions: [session("1", { state: "booked" })],
      accounts: [
        {
          accountId: "a-1",
          scopingDates: ["2026-12-06", "2026-12-07"],
          fundingStatus: "confirmed",
        },
      ],
    });
    expect(countCriteria(base).agreeToScoping.count).toBe(0);
    const held = heldSessions(1);
    expect(
      countCriteria({
        ...held,
        accounts: [
          { accountId: "a-1", scopingDates: ["2026-12-06", "2026-12-07"], fundingStatus: "none" },
        ],
      }).agreeToScoping.count,
    ).toBe(1);
  });
  it("counts funding paths that are confirmed or hypothesised, once per account", () => {
    const base = heldSessions(3);
    const c = countCriteria({
      ...base,
      accounts: [
        { accountId: "a-1", scopingDates: [], fundingStatus: "confirmed" },
        { accountId: "a-2", scopingDates: [], fundingStatus: "hypothesised" },
        { accountId: "a-3", scopingDates: [], fundingStatus: "none" },
      ],
    });
    expect(c.fundingPath).toMatchObject({ count: 2, ids: ["a-1", "a-2"], incompleteIds: [] });
  });
  it("lists a held session's account with no qualification as a missing record", () => {
    const base = heldSessions(2);
    const c = countCriteria({
      ...base,
      accounts: [
        { accountId: "a-1", scopingDates: [], fundingStatus: "confirmed" },
        { accountId: "a-2", scopingDates: [], fundingStatus: null },
      ],
    });
    expect(c.fundingPath.count).toBe(1);
    expect(c.fundingPath.incompleteIds).toEqual(["a-2"]);
  });
});

describe("countCriteria: contact attempts", () => {
  it("counts messages sent to cohort contacts in the window plus manual attempts, excluding contacts that cannot be contacted", () => {
    const c = countCriteria(
      snapshot({
        contacts: [
          {
            contactId: "c-1",
            accountId: "a-1",
            contactable: true,
            messagesSent: [
              { messageId: "m1", sentAt: "2026-12-03T10:00:00.000Z" },
              { messageId: "m2", sentAt: "2026-11-20T10:00:00.000Z" },
            ],
          },
          {
            contactId: "c-2",
            accountId: "a-2",
            contactable: false,
            messagesSent: [{ messageId: "m3", sentAt: "2026-12-03T10:00:00.000Z" }],
          },
        ],
        manualAttempts: [
          { id: "o1", contactId: "c-1", accountId: "a-1", observedOn: "2026-12-04" },
          { id: "o2", contactId: "c-2", accountId: "a-2", observedOn: "2026-12-04" },
          { id: "o3", contactId: null, accountId: "a-3", observedOn: "2026-12-04" },
          { id: "o4", contactId: "c-1", accountId: "a-1", observedOn: "2026-11-01" },
        ],
      }),
    );
    expect(c.contactAttempts.ids).toEqual(["m1", "o1", "o3"]);
    expect(c.contactAttempts.count).toBe(3);
    expect(c.contactAttempts.excluded).toBe(2);
  });
});

describe("countCriteria", () => {
  it("is identical on repeat and empty for an empty snapshot", () => {
    const s = heldSessions(3);
    expect(countCriteria(s)).toEqual(countCriteria(s));
    const e = countCriteria(snapshot());
    expect(e.sessionsHeld.count).toBe(0);
    expect(e.contactAttempts.count).toBe(0);
  });
});
