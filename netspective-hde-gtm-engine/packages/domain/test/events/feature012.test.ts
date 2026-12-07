import { describe, expect, it } from "vitest";
import {
  FEATURE007_EVENT_PAYLOADS,
  FEATURE008_EVENT_PAYLOADS,
  FEATURE012_EVENT_PAYLOADS,
  toExperimentDecidedPayload,
  toOpportunityCreatedPayload,
  toOpportunityStageChangedPayload,
  toOutcomeRecordedPayload,
  toProposalSentPayload,
  toScopingCallRecordedPayload,
  toWorkshopNoShowPayload,
} from "../../src/index.js";

// Feature 012 task T009: strict identifier-and-code payloads, plus the two events added to owning modules.
const P = {
  ...FEATURE012_EVENT_PAYLOADS,
  "scoping_call.recorded": FEATURE008_EVENT_PAYLOADS["scoping_call.recorded"],
  "workshop.no_show": FEATURE007_EVENT_PAYLOADS["workshop.no_show"],
};
const valid = {
  "opportunity.created": { opportunity_id: "o1", account_id: "a1", previous_id: null },
  "opportunity.stage_changed": {
    opportunity_id: "o1",
    account_id: "a1",
    from_stage: "target_identified",
    to_stage: "researched",
    mode: "auto",
    reason_code: null,
  },
  "proposal.sent": {
    opportunity_id: "o1",
    account_id: "a1",
    offer_key: "offer-1",
    paid_type_key: null,
  },
  "outcome.recorded": {
    outcome_id: "c1",
    opportunity_id: "o1",
    account_id: "a1",
    result: "lost",
    reason_code: "timing",
  },
  "experiment.decided": { experiment_id: "e1", decision: "fail", fallback: null },
  "scoping_call.recorded": { scoping_call_id: "s1", qualification_id: "q1", account_id: "a1" },
  "workshop.no_show": { workshop_id: "w1", account_id: "a1" },
} as const;
const types = Object.keys(valid) as (keyof typeof valid)[];

describe("feature 012 event payloads", () => {
  it("registers the five new event types and adds one each to features 007 and 008", () => {
    expect(Object.keys(FEATURE012_EVENT_PAYLOADS).sort()).toEqual(
      [
        "experiment.decided",
        "opportunity.created",
        "opportunity.stage_changed",
        "outcome.recorded",
        "proposal.sent",
      ].sort(),
    );
    expect(Object.keys(FEATURE008_EVENT_PAYLOADS)).toContain("scoping_call.recorded");
    expect(Object.keys(FEATURE007_EVENT_PAYLOADS)).toContain("workshop.no_show");
  });
  it.each(types)("%s accepts identifiers and codes only", (type) => {
    expect(P[type].parse(valid[type])).toEqual(valid[type]);
  });
  it.each(types)("%s refuses a note, a name, an address or an amount", (type) => {
    for (const extra of [
      "notes",
      "note",
      "name",
      "email",
      "address",
      "amount",
      "text",
      "rationale",
    ]) {
      expect(P[type].safeParse({ ...valid[type], [extra]: "something" }).success).toBe(false);
    }
  });
  it.each(types)("%s refuses a missing required field", (type) => {
    for (const key of Object.keys(valid[type])) {
      const copy: Record<string, unknown> = { ...valid[type] };
      delete copy[key];
      expect(P[type].safeParse(copy).success, `${type} without ${key}`).toBe(false);
    }
  });
  it("refuses an unknown stage, mode, result or decision", () => {
    const stage = valid["opportunity.stage_changed"];
    expect(
      P["opportunity.stage_changed"].safeParse({ ...stage, to_stage: "negotiation" }).success,
    ).toBe(false);
    expect(P["opportunity.stage_changed"].safeParse({ ...stage, mode: "guess" }).success).toBe(
      false,
    );
    expect(
      P["outcome.recorded"].safeParse({ ...valid["outcome.recorded"], result: "maybe" }).success,
    ).toBe(false);
    expect(
      P["experiment.decided"].safeParse({
        experiment_id: "e1",
        decision: "approve",
        fallback: null,
      }).success,
    ).toBe(false);
    expect(
      P["experiment.decided"].safeParse({
        experiment_id: "e1",
        decision: "fail",
        fallback: "give_up",
      }).success,
    ).toBe(false);
  });
  it("builds payloads through the helpers and rejects extras there too", () => {
    expect(toOpportunityCreatedPayload(valid["opportunity.created"])).toEqual(
      valid["opportunity.created"],
    );
    expect(toOpportunityStageChangedPayload(valid["opportunity.stage_changed"])).toEqual(
      valid["opportunity.stage_changed"],
    );
    expect(toProposalSentPayload(valid["proposal.sent"])).toEqual(valid["proposal.sent"]);
    expect(toOutcomeRecordedPayload(valid["outcome.recorded"])).toEqual(valid["outcome.recorded"]);
    expect(toExperimentDecidedPayload(valid["experiment.decided"])).toEqual(
      valid["experiment.decided"],
    );
    expect(toScopingCallRecordedPayload(valid["scoping_call.recorded"])).toEqual(
      valid["scoping_call.recorded"],
    );
    expect(toWorkshopNoShowPayload(valid["workshop.no_show"])).toEqual(valid["workshop.no_show"]);
    expect(() =>
      toOpportunityCreatedPayload({ ...valid["opportunity.created"], note: "x" } as never),
    ).toThrow();
  });
});
