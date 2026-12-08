import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACCEPTANCE_ROOT, owned } from "./support/owner.js";
import { KnownFailures, Manifest } from "./support/schemas.js";

// Coverage report (feature 014 FR-024, FR-025): every guardrail and deterministic rule is listed with its
// owner and the checks that cover it. An entry with no check is printed as unchecked; a required guardrail
// may never be unchecked, and an expired known failure fails the run.
const owner = { feature: "014", requirement: "FR-024" };
const REQUIRED = [
  "phi.guard",
  "claims.linter",
  "injection.scanner",
  "suppression",
  "sql.rule",
  "routing",
  "capacity",
  "approval.gate",
];
const read = (name: string) => JSON.parse(readFileSync(join(ACCEPTANCE_ROOT, name), "utf8"));
const manifest = Manifest.parse(read("manifest.json"));
const REPO = join(ACCEPTANCE_ROOT, "..", "..");
const SPECS = join(REPO, "specs");

/** Every owner tag ("NNN FR-###") written in the acceptance files, with one file it appears in. */
function ownerTags(): Map<string, string> {
  const found = new Map<string, string>();
  const patterns = [
    /"(\d{3}) ((?:FR|SC)-\d{3})"/g,
    /feature: "(\d{3})", requirement: "((?:FR|SC)-\d{3})"/g,
    /"feature":\s*"(\d{3})",\s*"requirement":\s*"((?:FR|SC)-\d{3})"/g,
    /\[(\d{3}) ((?:FR|SC)-\d{3})\]/g,
  ];
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      if (n === "node_modules") return [];
      const full = join(dir, n);
      return statSync(full).isDirectory() ? walk(full) : /\.(ts|json)$/.test(n) ? [full] : [];
    });
  for (const file of walk(ACCEPTANCE_ROOT)) {
    if (file.endsWith("report.acc.test.ts")) continue; // fabricated owners for the report's own tests
    const text = readFileSync(file, "utf8");
    for (const re of patterns) {
      for (const m of text.matchAll(re)) {
        const tag = `${m[1]} ${m[2]}`;
        if (!found.has(tag)) found.set(tag, file.slice(ACCEPTANCE_ROOT.length + 1));
      }
    }
  }
  return found;
}

/** A check id is a path under tests/acceptance, without its extension. */
const resolves = (id: string): boolean =>
  [".acc.test.ts", ".json", ".ts"].some((ext) => existsSync(join(ACCEPTANCE_ROOT, `${id}${ext}`)));

describe(owned(owner, "guardrail coverage manifest"), () => {
  it("resolves every listed check to a file", () => {
    const missing = manifest.entries.flatMap((e) =>
      e.checks.filter((c) => !resolves(c)).map((c) => `${e.id}: ${c}`),
    );
    expect(missing, "checks that do not exist").toEqual([]);
  });

  it("has no entry still marked planned", () => {
    expect(manifest.entries.filter((e) => e.kind === "planned").map((e) => e.id)).toEqual([]);
  });

  it("gives every checked entry at least one check and every none entry a note", () => {
    for (const e of manifest.entries) {
      if (e.kind === "none") {
        expect(e.checks, e.id).toEqual([]);
        expect(e.note, `${e.id} needs a note saying where it is enforced`).toBeTruthy();
      } else {
        expect(e.checks.length, e.id).toBeGreaterThan(0);
      }
    }
  });

  it("never leaves a required guardrail unchecked", () => {
    const byId = new Map(manifest.entries.map((e) => [e.id, e]));
    for (const id of REQUIRED) {
      const entry = byId.get(id);
      expect(entry, `required guardrail ${id} is missing from the manifest`).toBeDefined();
      expect(entry!.kind, `required guardrail ${id} has no check`).not.toBe("none");
    }
  });

  it("prints the unchecked rules", () => {
    const unchecked = manifest.entries.filter((e) => e.kind === "none");
    console.info(
      `acceptance coverage: ${manifest.entries.length - unchecked.length} covered, ${unchecked.length} unchecked` +
        (unchecked.length ? ` (${unchecked.map((e) => e.id).join(", ")})` : ""),
    );
    expect(unchecked.length).toBeLessThan(manifest.entries.length);
  });

  it("has no expired known failure", () => {
    const today = new Date().toISOString().slice(0, 10);
    const failures = KnownFailures.parse(read("known-failures.json")).failures;
    const expired = failures.filter((f) => today >= f.expires).map((f) => `${f.id} (${f.ticket})`);
    expect(expired, "expired known failures").toEqual([]);
  });

  it("names, in every owner tag, a spec that exists and a requirement that spec defines", () => {
    const tags = ownerTags();
    expect(tags.size, "owner tags found").toBeGreaterThan(20);
    const bad: string[] = [];
    for (const [tag, where] of tags) {
      const [feature, requirement] = tag.split(" ") as [string, string];
      const dir = readdirSync(SPECS).find((d) => d.startsWith(`${feature}-`));
      if (!dir) {
        bad.push(`${tag} (${where}): no specs/${feature}-* folder`);
        continue;
      }
      const spec = readFileSync(join(SPECS, dir, "spec.md"), "utf8");
      if (!new RegExp(`\\*\\*${requirement}\\*\\*`).test(spec)) {
        bad.push(`${tag} (${where}): ${requirement} is not defined in specs/${dir}/spec.md`);
      }
    }
    expect(bad, "owner tags that do not resolve").toEqual([]);
  });

  it("covers every constitution principle with at least one manifest entry", () => {
    const constitution = readFileSync(join(REPO, ".specify", "memory", "constitution.md"), "utf8");
    const principles = [...constitution.matchAll(/^### ([IVXL]+)\. /gm)].map((m) => m[1]!);
    expect(principles.length, "principles found in the constitution").toBe(18);
    const covering = (p: string) => manifest.entries.filter((e) => e.principles.includes(p));
    const unlisted = principles.filter((p) => covering(p).length === 0);
    expect(unlisted, "principles no manifest entry lists").toEqual([]);
    const unknown = manifest.entries.flatMap((e) =>
      e.principles.filter((p) => !principles.includes(p)).map((p) => `${e.id}: ${p}`),
    );
    expect(unknown, "manifest principles not in the constitution").toEqual([]);
    const onlyElsewhere = principles.filter((p) => covering(p).every((e) => e.kind === "none"));
    console.info(
      `acceptance coverage: ${principles.length} principles listed` +
        (onlyElsewhere.length
          ? `; checked only outside this suite: ${onlyElsewhere.join(", ")}`
          : ""),
    );
  });
});
