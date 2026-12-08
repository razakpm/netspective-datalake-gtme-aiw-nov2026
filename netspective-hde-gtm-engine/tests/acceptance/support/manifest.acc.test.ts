import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACCEPTANCE_ROOT } from "./owner.js";
import { KnownFailures, Manifest } from "./schemas.js";

const read = (name: string) => JSON.parse(readFileSync(join(ACCEPTANCE_ROOT, name), "utf8"));

describe("[014 FR-024] manifest and known-failure files", () => {
  it("validates the manifest and gives every entry an owner, a kind and checks", () => {
    const manifest = Manifest.parse(read("manifest.json"));
    const ids = manifest.entries.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of manifest.entries) {
      expect(e.owner.feature).toMatch(/^\d{3}$/);
      if (e.kind !== "none" && e.kind !== "planned") expect(e.checks.length).toBeGreaterThan(0);
    }
  });
  it("validates the known-failure register", () => {
    expect(() => KnownFailures.parse(read("known-failures.json"))).not.toThrow();
  });
});
