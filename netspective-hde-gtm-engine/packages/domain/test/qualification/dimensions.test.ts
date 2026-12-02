import { describe, expect, it } from "vitest";
import {
  BUDGET_OWNER,
  BUYER_STATEMENT_DIMENSIONS,
  CONDITION_KEYS,
  DIMENSIONS,
  FACT_ROWS,
  FUNDING_CATEGORIES,
  QUALIFICATION_OUTCOMES,
  PERSON_DIMENSIONS,
  REASON_KEYS,
  SOURCES,
} from "../../src/qualification/dimensions.js";

// Task T011.
describe("qualification dimensions", () => {
  it("has exactly the ten dimensions of the spec, in order", () => {
    expect([...DIMENSIONS]).toEqual([
      "problem",
      "impact",
      "owner",
      "champion",
      "economic_buyer",
      "urgency",
      "funding_path",
      "scope",
      "evidence_available",
      "next_step",
    ]);
  });
  it("holds eleven fact rows, the budget owner being the eleventh and never a dimension", () => {
    expect(FACT_ROWS).toHaveLength(11);
    expect([...FACT_ROWS]).toEqual([...DIMENSIONS, "budget_owner"]);
    expect((DIMENSIONS as readonly string[]).includes(BUDGET_OWNER)).toBe(false);
  });
  it("names the person and buyer-statement dimensions", () => {
    expect([...PERSON_DIMENSIONS]).toEqual(["owner", "champion", "economic_buyer", "budget_owner"]);
    expect([...BUYER_STATEMENT_DIMENSIONS].sort()).toEqual(
      ["budget_owner", "economic_buyer", "funding_path", "owner", "problem"].sort(),
    );
  });
  it("has the exact reason, outcome, source, category and condition lists", () => {
    expect([...REASON_KEYS]).toEqual([
      "pain_not_material",
      "no_clear_owner",
      "no_funding_path",
      "timing_not_established",
      "procurement_friction",
      "existing_solution_adequate",
      "outside_icp",
      "delivery_capability_mismatch",
      "no_response",
      "other",
    ]);
    expect([...QUALIFICATION_OUTCOMES]).toEqual(["qualified", "not_qualified", "defer"]);
    expect([...SOURCES]).toEqual(["workshop", "call", "email"]);
    expect([...FUNDING_CATEGORIES]).toEqual([
      "state_program_funds",
      "data_ai_budget",
      "grant",
      "operating_budget",
      "other",
    ]);
    expect([...CONDITION_KEYS]).toEqual([
      "economic_buyer_named_confirmed",
      "funding_confirmed_in_session",
      "pilot_owner_named_confirmed",
      "budget_owner_named_confirmed",
    ]);
  });
});
