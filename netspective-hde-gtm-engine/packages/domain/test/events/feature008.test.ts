import { describe, expect, it } from "vitest";
import { FEATURE008_EVENT_PAYLOADS } from "../../src/index.js";

// Task T009: strict identifier-only payloads for feature 008.
const P = FEATURE008_EVENT_PAYLOADS;
const q = { qualification_id: "q1", account_id: "a1", offer_id: "offer-1" };
const valid = {
  "problem.validated": q,
  "economic_buyer.identified": q,
  "funding_path.confirmed": q,
  "qualification.updated": {
    qualification_id: "q1",
    offer_id: "offer-1",
    sql_met: true,
    outcome: null,
    rule_version_no: 1,
  },
  "scope.requested": {
    scope_request_id: "s1",
    qualification_id: "q1",
    offer_id: "offer-1",
    engagement_type_key: "sender_readiness_sprint",
  },
} as const;
const types = Object.keys(valid) as (keyof typeof valid)[];

describe("feature 008 event payloads", () => {
  it("registers the five event types", () => {
    // "scoping_call.recorded" was added by feature 012 and is tested in feature012.test.ts.
    expect(
      Object.keys(P)
        .filter((k) => k !== "scoping_call.recorded")
        .sort(),
    ).toEqual([...types].sort());
  });
  it.each(types)("%s accepts identifiers only", (type) => {
    expect(P[type].parse(valid[type])).toEqual(valid[type]);
  });
  it.each(types)("%s rejects names, text, notes, reasons, dates and amounts", (type) => {
    for (const extra of [
      "name",
      "note",
      "reason",
      "text",
      "statement",
      "date",
      "amount",
      "email",
    ]) {
      expect(P[type].safeParse({ ...valid[type], [extra]: "something" }).success).toBe(false);
    }
  });
  it("rejects missing and malformed values", () => {
    for (const type of types) expect(P[type].safeParse({}).success).toBe(false);
    const u = valid["qualification.updated"];
    expect(P["qualification.updated"].safeParse({ ...u, sql_met: "yes" }).success).toBe(false);
    expect(P["qualification.updated"].safeParse({ ...u, outcome: "won" }).success).toBe(false);
    expect(P["qualification.updated"].safeParse({ ...u, outcome: "defer" }).success).toBe(true);
    expect(P["qualification.updated"].safeParse({ ...u, rule_version_no: 0 }).success).toBe(false);
    expect(P["problem.validated"].safeParse({ ...q, qualification_id: "" }).success).toBe(false);
  });
});
