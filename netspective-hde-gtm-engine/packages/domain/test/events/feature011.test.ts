import { describe, expect, it } from "vitest";
import {
  FEATURE011_EVENT_PAYLOADS,
  toIntentAssessedPayload,
  toNbaDecidedPayload,
  toNbaExpiredPayload,
  toNbaFlaggedPayload,
  toNbaProposedPayload,
} from "../../src/index.js";

// Feature 011 task T008: strict identifier-and-code payloads.
const P = FEATURE011_EVENT_PAYLOADS;
const valid = {
  "intent.assessed": {
    assessment_id: "as1",
    account_id: "a1",
    confidence: "low",
    buying_stage: "no_signal",
  },
  "nba.proposed": {
    action_id: "n1",
    account_id: "a1",
    action: "research_account",
    assisted: false,
    supersedes: null,
  },
  "nba.decided": {
    action_id: "n1",
    account_id: "a1",
    action: "research_account",
    decision: "reject",
    reason_code: "wrong_timing",
  },
  "nba.expired": { action_id: "n1", account_id: "a1" },
  "nba.flagged": { action_id: "n1", account_id: "a1", rule: "inputs_changed" },
} as const;
const types = Object.keys(valid) as (keyof typeof valid)[];

describe("feature 011 event payloads", () => {
  it("registers the five event types", () => {
    expect(Object.keys(P).sort()).toEqual([...types].sort());
  });
  it.each(types)("%s accepts identifiers and codes only", (type) => {
    expect(P[type].parse(valid[type])).toEqual(valid[type]);
  });
  it.each(types)("%s refuses a rationale, notes, a name or an address", (type) => {
    for (const extra of ["rationale", "notes", "reason", "name", "email", "address", "text"]) {
      expect(P[type].safeParse({ ...valid[type], [extra]: "something" }).success).toBe(false);
    }
  });
  it("takes codes from fixed lists", () => {
    expect(
      P["intent.assessed"].safeParse({ ...valid["intent.assessed"], confidence: "certain" })
        .success,
    ).toBe(false);
    expect(
      P["nba.proposed"].safeParse({ ...valid["nba.proposed"], action: "send_email" }).success,
    ).toBe(false);
    expect(
      P["nba.decided"].safeParse({ ...valid["nba.decided"], decision: "approve" }).success,
    ).toBe(false);
    expect(
      P["nba.decided"].safeParse({ ...valid["nba.decided"], reason_code: "because" }).success,
    ).toBe(false);
    expect(
      P["nba.flagged"].safeParse({ ...valid["nba.flagged"], rule: "offer_full" }).success,
    ).toBe(true);
    expect(P["nba.flagged"].safeParse({ ...valid["nba.flagged"], rule: "Some Rule" }).success).toBe(
      false,
    );
  });
  it("builds payloads through the helpers", () => {
    expect(toIntentAssessedPayload(valid["intent.assessed"])).toEqual(valid["intent.assessed"]);
    expect(toNbaProposedPayload({ ...valid["nba.proposed"], supersedes: "n0" }).supersedes).toBe(
      "n0",
    );
    expect(toNbaDecidedPayload({ ...valid["nba.decided"], reason_code: null }).reason_code).toBe(
      null,
    );
    expect(toNbaExpiredPayload(valid["nba.expired"])).toEqual(valid["nba.expired"]);
    expect(toNbaFlaggedPayload(valid["nba.flagged"])).toEqual(valid["nba.flagged"]);
  });
});
