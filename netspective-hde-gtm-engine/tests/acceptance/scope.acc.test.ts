import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { owned } from "./support/owner.js";

// Scope guard (feature 014 FR-018): the acceptance suite adds no product behaviour. A change that touches
// product source fails here; tests, fixtures, tools, docs, CI and configuration are allowed.
const owner = { feature: "014", requirement: "FR-018" };

const FORBIDDEN = [/^apps\/[^/]+\/src\//, /^packages\/[^/]+\/src\//];
const ALLOWED = [
  /^tests\//,
  /^tools\//,
  /^specs\//,
  /^docs\//,
  /^\.github\//,
  /^\.specify\//,
  /^\.claude\//,
  /^apps\/[^/]+\/test-support\//,
  /^apps\/[^/]+\/test\//,
  /^apps\/[^/]+\/e2e\//,
  /^(vitest\.config\.ts|eslint\.config\.js|package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.gitignore|\.prettierignore|CLAUDE\.md)$/,
];

/** Paths changed outside what a tests-only feature may touch. Forbidden wins over allowed. */
export function outOfScope(paths: string[]): string[] {
  return paths.filter((p) => FORBIDDEN.some((r) => r.test(p)) || !ALLOWED.some((r) => r.test(p)));
}

describe(owned(owner, "scope guard: tests only, no product change"), () => {
  it("classifies allowed and forbidden paths", () => {
    const allowed = [
      "tests/acceptance/scenarios/a-icp1-offer1.acc.test.ts",
      "tools/acceptance-report.mjs",
      "specs/014-acceptance-suite/tasks.md",
      "docs/adr/ADR-028-acceptance-suite.md",
      ".github/workflows/ci.yml",
      "apps/api/test-support/identity-fixture.ts",
      "apps/api/test/contacts-routes.int.test.ts",
      "apps/web/e2e/a.spec.ts",
      "vitest.config.ts",
      "pnpm-lock.yaml",
    ];
    const forbidden = [
      "apps/api/src/modules/contacts/service.ts",
      "apps/web/src/components/shell/FormError.tsx",
      "packages/domain/src/privacy/guard.ts",
      "packages/db/src/migrations/001.sql",
      "apps/api/package.json",
      "README.md",
    ];
    expect(outOfScope(allowed)).toEqual([]);
    expect(outOfScope(forbidden)).toEqual(forbidden);
  });

  it.skipIf(process.env.CI !== "true")(
    "changes nothing outside the allowed paths versus origin/main",
    () => {
      const git = (...args: string[]) => spawnSync("git", args, { encoding: "utf8" });
      const base = git("merge-base", "origin/main", "HEAD");
      expect(base.status, `git merge-base failed: ${base.stderr}`).toBe(0);
      const prefix = git("rev-parse", "--show-prefix").stdout.trim();
      const diff = git("diff", "--name-only", base.stdout.trim(), "HEAD");
      expect(diff.status, `git diff failed: ${diff.stderr}`).toBe(0);
      const changed = diff.stdout
        .split("\n")
        .filter(Boolean)
        .map((p) => (prefix && p.startsWith(prefix) ? p.slice(prefix.length) : p));
      expect(
        outOfScope(changed),
        "paths changed outside tests, fixtures, tools, docs, CI and config",
      ).toEqual([]);
    },
  );
});
