import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { guardText } from "@gtm/domain";
import { describe, expect, it } from "vitest";
import { ACCEPTANCE_ROOT, owned } from "./support/owner.js";

// Synthetic-only guard (feature 014 FR-016, constitution: synthetic data only). Every fixture and
// acceptance file is run through the PHI guard, and every email address must be on a reserved domain.
// Files that exist to hold prohibited samples are an explicit, short allow-list.
const owner = { feature: "014", requirement: "FR-016" };
const REPO = join(ACCEPTANCE_ROOT, "..", "..");
const ROOTS = [join(REPO, "tests", "fixtures"), ACCEPTANCE_ROOT];
// Each file below holds a deliberately prohibited sample (a fake identifier, a fake secret, a personal
// mail domain) that a feature's own tests need in order to prove rejection. Nothing here is a real value.
const ALLOW_PROHIBITED = new Set([
  "tests/fixtures/phi-samples/prohibited.json",
  "tests/fixtures/calendar/google/token-success.json",
  "tests/fixtures/content/model-outputs.json",
  "tests/fixtures/qualification/notes/patient-like.txt",
  "tests/fixtures/qualification/wording-cases.json",
  "tests/fixtures/research/pages/phi-like.json",
  "tests/fixtures/synthetic-orgs/organisations.csv",
  "tests/acceptance/scenarios/b-icp2-offer6.acc.test.ts",
  "tests/acceptance/scenarios/d-phi-boundary.acc.test.ts",
  "tests/acceptance/support/report.acc.test.ts",
]);
const ALLOW_PERSONAL_DOMAIN = new Set(["tests/fixtures/synthetic-orgs/contacts-invalid.csv"]);
const RESERVED = /(^|\.)(example|example\.org|example\.com|invalid|test|localhost)$/i;
const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g;

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (/\.(json|ts|md|csv|txt)$/.test(name)) yield full;
  }
}
const files = ROOTS.flatMap((r) => [...walk(r)]).map((f) => ({
  rel: relative(REPO, f),
  text: readFileSync(f, "utf8"),
}));

describe(owned(owner, "only synthetic data in fixtures and acceptance files"), () => {
  it("finds files to check", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it("the PHI guard flags nothing outside the allow-listed sample files", () => {
    const flagged = files
      .filter((f) => !ALLOW_PROHIBITED.has(f.rel))
      .map((f) => ({ rel: f.rel, d: guardText(f.text) }))
      .filter((f) => f.d.decision !== "allow")
      .map((f) => `${f.rel}: ${f.d.rule_ids.join(",")}`);
    expect(flagged, "files the PHI guard flags").toEqual([]);
  });

  it("every email address uses a reserved domain", () => {
    const bad: string[] = [];
    for (const f of files.filter((x) => !ALLOW_PERSONAL_DOMAIN.has(x.rel))) {
      for (const m of f.text.matchAll(EMAIL)) {
        if (!RESERVED.test(m[1]!)) bad.push(`${f.rel}: domain ${m[1]}`);
      }
    }
    expect([...new Set(bad)], "non-reserved email domains").toEqual([]);
  });

  it("the allow-list holds only files that exist", () => {
    const present = new Set(files.map((f) => f.rel));
    expect([...ALLOW_PROHIBITED].filter((p) => !present.has(p))).toEqual([]);
  });
});
