import { describe, expect, it } from "vitest";
import {
  ACTION_SPECS,
  CONTACT_ACTIONS,
  EXCLUDED_FIT_ACTIONS,
  INTENT_DIMENSIONS,
  LOW_CONFIDENCE_ACTIONS,
  NBA_ACTIONS,
  OFFER_ACTIONS,
  REF_KINDS,
  REJECT_REASONS,
  SUPERSEDE_REASONS,
} from "../../src/index.js";

// Feature 011 task T009: the 15 actions and their fixed attributes (research R-07, hypotheses).
describe("the action list", () => {
  it("is exactly the 15 actions of FR-009", () => {
    expect(NBA_ACTIONS).toHaveLength(15);
    expect(Object.keys(ACTION_SPECS).sort()).toEqual([...NBA_ACTIONS].sort());
  });
  it("fixes the approval per action", () => {
    const by = (approval: string) =>
      NBA_ACTIONS.filter((a) => ACTION_SPECS[a].approval === approval);
    expect(by("none")).toEqual([
      "do_nothing",
      "research_account",
      "verify_icp",
      "enrich_stakeholder",
    ]);
    expect(by("approve")).toEqual([
      "prepare_paid_scope",
      "alert_service_lead",
      "disqualify_or_defer",
    ]);
    expect(by("decide")).toHaveLength(8);
  });
  it("gives the service lead scope, alert, brief and disqualify", () => {
    expect(NBA_ACTIONS.filter((a) => ACTION_SPECS[a].ownerRole === "sales_service_lead")).toEqual([
      "prepare_brief",
      "prepare_paid_scope",
      "alert_service_lead",
      "disqualify_or_defer",
    ]);
  });
  it("names the contact actions and the offer actions", () => {
    expect(CONTACT_ACTIONS).toEqual([
      "request_artifact",
      "invite_offer_1",
      "invite_offer_6",
      "offer_offer_5",
      "schedule_call",
      "request_qualification_info",
    ]);
    expect(OFFER_ACTIONS).toEqual(["invite_offer_1", "invite_offer_6", "offer_offer_5"]);
    expect(ACTION_SPECS.enrich_stakeholder.targetKind).toBe("stakeholder_role");
    expect(ACTION_SPECS.suppress_contact.targetKind).toBe("contact");
  });
  it("keeps the gate lists inside the action list, with do nothing in both", () => {
    expect(LOW_CONFIDENCE_ACTIONS).toEqual([
      "research_account",
      "verify_icp",
      "enrich_stakeholder",
      "do_nothing",
    ]);
    expect(EXCLUDED_FIT_ACTIONS).toContain("do_nothing");
  });
  it("lists the typed values of the data model", () => {
    expect(INTENT_DIMENSIONS).toHaveLength(18);
    expect(REF_KINDS).toHaveLength(13);
    expect(REJECT_REASONS).toHaveLength(6);
    expect(SUPERSEDE_REASONS).not.toContain("expired");
  });
});
