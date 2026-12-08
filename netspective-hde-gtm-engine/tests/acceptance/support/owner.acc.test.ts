import { describe, expect, it } from "vitest";
import { knownFailure, owned } from "./owner.js";
import type { KnownFailures } from "./schemas.js";

const failures: KnownFailures = {
  failures: [
    {
      id: "scenarios/G.03",
      ticket: "BUG-123",
      owner: { feature: "006", requirement: "FR-010" },
      expires: "2027-01-15",
    },
  ],
};

describe("[014 FR-025] owner tags and known failures", () => {
  it("tags a title with the owning feature and requirement", () => {
    expect(owned({ feature: "008", requirement: "FR-020" }, "scoping")).toBe(
      "[008 FR-020] scoping",
    );
    expect(owned("008 FR-020", "scoping")).toBe("[008 FR-020] scoping");
  });
  it("skips a known failure before its expiry, naming the ticket", () => {
    const d = knownFailure("scenarios/G.03", new Date("2027-01-14T00:00:00Z"), failures);
    expect(d).toMatchObject({ skip: true });
    expect(d.reason).toContain("BUG-123");
  });
  it("throws on or after the expiry, with the ticket in the message", () => {
    expect(() =>
      knownFailure("scenarios/G.03", new Date("2027-01-15T00:00:00Z"), failures),
    ).toThrow(/BUG-123/);
  });
  it("does not skip an id that is not a known failure", () => {
    expect(knownFailure("scenarios/A.01", new Date(), failures)).toEqual({ skip: false });
  });
});
