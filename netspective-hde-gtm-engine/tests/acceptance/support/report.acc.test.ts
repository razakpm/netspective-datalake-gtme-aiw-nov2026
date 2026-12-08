import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACCEPTANCE_ROOT } from "./owner.js";
import { redact, renderReport } from "../../../tools/acceptance-report.mjs";

const results = {
  testResults: [
    {
      name: "/work/repo/tests/acceptance/scenarios/d-phi-boundary.acc.test.ts",
      assertionResults: [
        {
          status: "failed",
          title: "upload is quarantined",
          fullName: "[001 FR-006] upload is quarantined",
          ancestorTitles: ["[001 FR-006] Scenario D"],
          failureMessages: [
            "AssertionError: expected 'accepted' to be 'quarantined'\nExpected: \"quarantined\"\nReceived: \"accepted for MRN: 00123456 pat@acceptance.example SSN 123-45-6789\"",
          ],
        },
        { status: "passed", title: "ok", fullName: "[001 FR-006] ok", failureMessages: [] },
      ],
    },
  ],
};

describe("[014 FR-021] the failure report", () => {
  it("prints the owner, the place, expected and actual, without matched content", () => {
    const report = renderReport(results);
    expect(report).toContain("1 failing check(s)");
    expect(report).toContain("owner:    001 FR-006");
    expect(report).toContain("tests/acceptance/scenarios/d-phi-boundary.acc.test.ts");
    expect(report).toContain("expected:");
    expect(report).not.toMatch(/00123456|123-45-6789|pat@acceptance\.example/);
    expect(report).toContain("[redacted]");
  });
  it("redacts dates, long digit runs and tokens", () => {
    const out = redact("born 1980-04-02 acct 1234567890123 Bearer abcdefgh12345678");
    expect(out).not.toMatch(/1980|1234567890123|abcdefgh/);
  });
  it("reports a clean run as zero failures", () => {
    expect(renderReport({ testResults: [] })).toContain("0 failing check(s)");
  });

  it("reports a real failing run: owner, expected and actual, no matched content", () => {
    const dir = mkdtempSync(join(tmpdir(), "acc-report-"));
    try {
      writeFileSync(
        join(dir, "tmp.test.ts"),
        `test("[001 FR-006] a temporary failing check", () => {
  expect("accepted for pat@acceptance.example SSN 123-45-6789").toBe("quarantined");
});\n`,
      );
      writeFileSync(
        join(dir, "vitest.config.mjs"),
        "export default { test: { globals: true } };\n",
      );
      const results = join(dir, "results.json");
      const repo = join(ACCEPTANCE_ROOT, "..", "..");
      const run = spawnSync(
        "pnpm",
        ["exec", "vitest", "run", "--root", dir, "--reporter=json", `--outputFile.json=${results}`],
        { cwd: repo, encoding: "utf8" },
      );
      expect(run.status, "the temporary run must fail").not.toBe(0);
      const report = spawnSync("node", [join(repo, "tools", "acceptance-report.mjs"), results], {
        cwd: dir,
        encoding: "utf8",
      });
      const out = `${report.stdout}`;
      expect(out).toContain("1 failing check(s)");
      expect(out).toContain("owner:    001 FR-006");
      expect(out).toContain("expected:");
      expect(out).not.toMatch(/123-45-6789|pat@acceptance\.example/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
