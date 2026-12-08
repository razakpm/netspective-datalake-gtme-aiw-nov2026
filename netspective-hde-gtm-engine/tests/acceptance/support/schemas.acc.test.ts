import { describe, expect, it } from "vitest";
import { KnownFailures, Manifest, MatrixFile } from "./schemas.js";

const owner = { feature: "005", requirement: "FR-010" };

describe("[014 FR-017] file schemas", () => {
  it("accepts the examples of the contract", () => {
    expect(() =>
      Manifest.parse({
        entries: [{ id: "phi.guard", owner, kind: "corpus", checks: ["guardrails/phi-corpus"] }],
      }),
    ).not.toThrow();
    expect(() =>
      MatrixFile.parse({
        name: "capacity",
        owner,
        dimensions: { limit: ["none", "0", "3"], usage: ["below", "at", "above"] },
        rows: [{ values: { limit: "3", usage: "at" }, expect: "full", reason: "capacity_reached" }],
      }),
    ).not.toThrow();
    expect(() =>
      KnownFailures.parse({
        failures: [{ id: "scenarios/G.03", ticket: "BUG-123", owner, expires: "2027-01-15" }],
      }),
    ).not.toThrow();
  });

  it("rejects a row naming an unknown field", () => {
    expect(() =>
      MatrixFile.parse({
        name: "x",
        owner,
        dimensions: { a: ["1"] },
        rows: [{ values: { a: "1" }, expect: "e", reason: "r", surprise: true }],
      }),
    ).toThrow();
  });
});
