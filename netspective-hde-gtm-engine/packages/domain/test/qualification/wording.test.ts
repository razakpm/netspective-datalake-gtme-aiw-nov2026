import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { environmentProblems, qualificationTextProblems } from "../../src/qualification/wording.js";

// Task T013, over tests/fixtures/qualification/wording-cases.json.
const cases = JSON.parse(
  readFileSync(
    new URL("../../../../tests/fixtures/qualification/wording-cases.json", import.meta.url),
    "utf8",
  ),
) as {
  passing: string[];
  failing: { text: string; code: string }[];
  environmentPassing: string[];
  environmentFailing: string[];
};

describe("qualificationTextProblems", () => {
  it.each(cases.failing)("refuses $text as $code", ({ text, code }) => {
    expect(qualificationTextProblems([text])).toContain(code);
  });
  it.each(cases.passing)("accepts %s", (text) => {
    expect(qualificationTextProblems([text])).toEqual([]);
  });
  it("allows the bare word budget but not a figure next to it", () => {
    expect(qualificationTextProblems(["the data or AI budget owner"])).toEqual([]);
    expect(qualificationTextProblems(["budget of 200"])).toContain("price_stated");
  });
  it("checks every text and reports each code once", () => {
    expect(qualificationTextProblems(["pricing", "a discount", "SLA", "warranty"]).sort()).toEqual([
      "price_stated",
      "service_level_stated",
      "warranty_stated",
    ]);
  });
});

describe("environmentProblems", () => {
  it.each(cases.environmentFailing)("refuses %s", (text) => {
    expect(environmentProblems(text)).toEqual(["environment_not_accepted"]);
  });
  it.each(cases.environmentPassing)("accepts %s", (text) => {
    expect(environmentProblems(text)).toEqual([]);
  });
});
