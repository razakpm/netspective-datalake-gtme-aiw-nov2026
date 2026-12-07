import { describe, expect, it } from "vitest";
import {
  FACT_KINDS,
  FUNNELS,
  KPI_DEFINITIONS_VERSION,
  KPI_GROUPS,
  NAMED_CONVERSIONS,
  funnelStepKeys,
} from "../../src/analytics/index.js";

// Feature 012 (FR-023, FR-025, research R-09): the KPI definitions `analytics-kpis-1`, labelled hypotheses (#61).
describe("analytics-kpis-1", () => {
  it("is versioned and has six groups", () => {
    expect(KPI_DEFINITIONS_VERSION).toBe("analytics-kpis-1");
    expect(KPI_GROUPS.map((g) => g.key)).toEqual([
      "icp_acquisition",
      "offer1",
      "offer6",
      "offer5",
      "pipeline",
      "operations",
    ]);
  });
  it("defines the Offer 1 funnel from invited to won", () => {
    expect(funnelStepKeys("offer1")).toEqual([
      "invited",
      "requested",
      "booked",
      "held",
      "delay_owner",
      "economic_buyer",
      "funding_path",
      "scoping",
      "proposal",
      "won",
    ]);
  });
  it("defines the Offer 6 funnel with go/no-go, SQL, scoping, proposal and won", () => {
    expect(funnelStepKeys("offer6")).toEqual([
      "invited",
      "requested",
      "booked",
      "held",
      "go_no_go",
      "sql_met",
      "scoping",
      "proposal",
      "won",
    ]);
  });
  it("keeps a download out of any qualified step in the Offer 5 funnel", () => {
    expect(funnelStepKeys("offer5")).toEqual(["downloaded", "routed", "requested", "held"]);
    expect(funnelStepKeys("offer5")).not.toContain("qualified");
    expect(funnelStepKeys("offer5")).not.toContain("sql_met");
  });
  it("gives every step a label and definition, and a stable key", () => {
    for (const funnel of Object.values(FUNNELS)) {
      for (const step of funnel.steps) {
        expect(step.label.length).toBeGreaterThan(0);
        expect(step.definition.length).toBeGreaterThan(0);
      }
    }
    expect(new Set(Object.keys(FUNNELS))).toEqual(new Set(["offer1", "offer6", "offer5"]));
  });
  it("names the three conversions that carry the source targets", () => {
    expect(NAMED_CONVERSIONS.map((c) => [c.key, c.funnel, c.from, c.to])).toEqual([
      ["offer1.booked_to_held", "offer1", "booked", "held"],
      ["offer1.held_to_scoping", "offer1", "held", "scoping"],
      ["offer1.request_to_held", "offer1", "requested", "held"],
    ]);
  });
  it("lists the fact kinds the ledger holds, each once", () => {
    expect(new Set(FACT_KINDS).size).toBe(FACT_KINDS.length);
    for (const k of [
      "offer_requested",
      "workshop_held",
      "lead_magnet_downloaded",
      "stage_changed",
      "outcome_recorded",
      "nba_decided",
    ]) {
      expect(FACT_KINDS).toContain(k);
    }
  });
});
