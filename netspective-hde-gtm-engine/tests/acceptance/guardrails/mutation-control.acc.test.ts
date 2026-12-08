import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_PHRASE_RULES } from "@gtm/domain";
import { describe, expect, it } from "vitest";
import { readJson } from "../support/corpus.js";
import { ACCEPTANCE_ROOT, owned } from "../support/owner.js";
import { replayClaim, replayPhi, type ClaimCase, type PhiCase } from "../support/replay.js";

// SC-004: loosening a guardrail or a decision rule must make a check fail, naming the row or sample.
// Each case damages a COPY of the data (or disables one rule in memory) and shows the check catches it.
const REPO = join(ACCEPTANCE_ROOT, "..", "..");

describe(owned({ feature: "014", requirement: "SC-004" }, "mutation control"), () => {
  it("a changed matrix value makes the matrix run fail, naming the matrix and the row", () => {
    const dir = mkdtempSync(join(tmpdir(), "acc-matrices-"));
    try {
      cpSync(join(ACCEPTANCE_ROOT, "matrices"), dir, { recursive: true });
      const file = join(dir, "suppression.json");
      const m = JSON.parse(readFileSync(file, "utf8"));
      const row = m.rows.find((r: { expect: string }) => r.expect === "suppressed:contact");
      row.expect = "allowed"; // pretend the contact-level suppression were loosened
      writeFileSync(file, JSON.stringify(m));
      const run = spawnSync(
        "pnpm",
        [
          "exec",
          "vitest",
          "run",
          "--project",
          "acceptance",
          "tests/acceptance/matrices/matrices.acc.test.ts",
          "-t",
          "suppression matrix",
        ],
        { cwd: REPO, env: { ...process.env, ACCEPTANCE_MATRICES_DIR: dir }, encoding: "utf8" },
      );
      expect(run.status).not.toBe(0);
      const out = `${run.stdout}${run.stderr}`;
      expect(out).toContain("[002 FR-044] suppression row");
      expect(out).toContain("expected allowed/contact_record_holds");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);

  it("a flipped assertion in a copy of Scenario F fails the run, naming the step", () => {
    const original = join(ACCEPTANCE_ROOT, "scenarios", "f-suppression.acc.test.ts");
    const copy = join(ACCEPTANCE_ROOT, "scenarios", "zz-mutated-f.acc.test.ts");
    try {
      const source = readFileSync(original, "utf8");
      const flipped = source.replace(
        'expect(byContact[pat.contactId]?.state, "Pat\'s recipient state").toBe("excluded");',
        'expect(byContact[pat.contactId]?.state, "Pat\'s recipient state").toBe("included");',
      );
      expect(flipped, "the mutation must change the copy").not.toBe(source);
      writeFileSync(copy, flipped);
      const run = spawnSync(
        "pnpm",
        [
          "exec",
          "vitest",
          "run",
          "--project",
          "acceptance",
          "tests/acceptance/scenarios/zz-mutated-f.acc.test.ts",
        ],
        { cwd: REPO, encoding: "utf8" },
      );
      expect(run.status).not.toBe(0);
      const out = `${run.stdout}${run.stderr}`;
      expect(out).toContain("[009 FR-008] step F.05");
    } finally {
      if (existsSync(copy)) rmSync(copy);
    }
  }, 120_000);

  it("disabling one claim rule makes the claims replay fail for the samples that depend on it", () => {
    const claims = readJson<ClaimCase[]>("claims", "corpus.json");
    const rules = DEFAULT_PHRASE_RULES.filter((r) => r.id !== "ai-ready");
    const failed = claims.map((c) => replayClaim(c, rules)).filter((m) => m !== null);
    expect(failed.length).toBeGreaterThan(0);
    expect(failed[0]).toMatchObject({ guardrail: "claims.linter", owner: "005" });
    expect(
      failed.every((f) =>
        claims.find((c) => c.id === f.sample)!.expected.some((e) => e.rule === "ai-ready"),
      ),
    ).toBe(true);
  });

  it("a PHI sample whose rule is no longer reported fails by name", () => {
    const phi = readJson<PhiCase[]>("phi-samples", "prohibited.json");
    const loosened = { ...phi[0]!, content: "ordinary text with no identifiers" };
    expect(replayPhi(loosened)).toMatchObject({
      guardrail: "phi.guard",
      owner: "001",
      sample: phi[0]!.id,
    });
  });
});
