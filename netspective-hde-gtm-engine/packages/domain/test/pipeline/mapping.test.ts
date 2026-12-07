import { describe, expect, it } from "vitest";
import {
  MAPPED_EVENT_TYPES,
  PIPELINE_MAPPING_VERSION,
  targetStagesFor,
} from "../../src/pipeline/index.js";

// Feature 012 (FR-003, research R-02): the event-to-stage mapping `pipeline-stages-1`, a labelled hypothesis.
describe("pipeline-stages-1", () => {
  it("is versioned", () => {
    expect(PIPELINE_MAPPING_VERSION).toBe("pipeline-stages-1");
  });
  it.each([
    ["account.created", {}, ["target_identified"]],
    ["account.researched", {}, ["researched"]],
    ["icp.fit_assessed", { fit: "strong" }, ["icp_matched"]],
    ["icp.fit_assessed", { fit: "possible" }, ["icp_matched"]],
    ["icp.fit_assessed", { fit: "weak" }, []],
    ["icp.fit_assessed", { fit: "excluded" }, []],
    ["icp.fit_assessed", { fit: "unknown" }, []],
    ["hypothesis.created", {}, ["hypothesis_formed"]],
    ["message.replied", { accountMatched: true }, ["engaged"]],
    ["message.replied", { accountMatched: false }, []],
    ["engagement.recorded", { engagementKind: "replied" }, ["engaged"]],
    ["engagement.recorded", { engagementKind: "form_submitted" }, ["engaged"]],
    ["engagement.recorded", { engagementKind: "intake_submitted" }, ["engaged"]],
    ["engagement.recorded", { engagementKind: "attended" }, ["engaged"]],
    ["engagement.recorded", { engagementKind: "opened" }, []],
    ["engagement.recorded", { engagementKind: "sent" }, []],
    ["lead_magnet.downloaded", {}, ["engaged", "offer_requested"]],
    ["offer.requested", {}, ["offer_requested"]],
    ["workshop.booked", {}, ["session_booked"]],
    ["workshop.held", {}, ["session_held"]],
    ["problem.validated", {}, ["problem_validated"]],
    ["qualification.updated", { qualified: true }, ["qualified"]],
    ["qualification.updated", { qualified: false }, []],
    ["scope.requested", {}, ["scoping"]],
    ["scoping_call.recorded", {}, ["scoping"]],
    ["message.sent", {}, []],
    ["nba.decided", {}, []],
    ["workshop.no_show", {}, []],
  ] as const)("maps %s %j to %j", (type, facts, expected) => {
    expect(targetStagesFor(type, facts)).toEqual(expected);
  });
  it("lists the event types it reads, each exactly once", () => {
    expect(new Set(MAPPED_EVENT_TYPES).size).toBe(MAPPED_EVENT_TYPES.length);
    for (const t of [
      "account.created",
      "account.researched",
      "icp.fit_assessed",
      "hypothesis.created",
      "message.replied",
      "engagement.recorded",
      "lead_magnet.downloaded",
      "offer.requested",
      "workshop.booked",
      "workshop.held",
      "problem.validated",
      "qualification.updated",
      "scope.requested",
      "scoping_call.recorded",
    ]) {
      expect(MAPPED_EVENT_TYPES).toContain(t);
    }
  });
  it("gives the same answer on repeat", () => {
    for (const type of MAPPED_EVENT_TYPES) {
      expect(
        targetStagesFor(type, { fit: "strong", accountMatched: true, qualified: true }),
      ).toEqual(targetStagesFor(type, { fit: "strong", accountMatched: true, qualified: true }));
    }
  });
});
