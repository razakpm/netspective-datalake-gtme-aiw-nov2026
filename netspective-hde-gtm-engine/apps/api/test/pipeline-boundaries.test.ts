import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Feature 012 task T003 (research R-01): `opportunities` never imports `analytics`; neither imports `intent`;
// both import other modules only through their public index; each writes only its own tables; the pure rules
// import no model or provider code.
const src = join(import.meta.dirname, "../src");
const domainSrc = join(import.meta.dirname, "../../../packages/domain/src");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") ? [p] : [];
  });
const read = (f: string) => readFileSync(f, "utf8");

const SHARED = ["audit_event", "outbox_event"];
const OPPORTUNITY_TABLES = [
  "scope_request",
  "scope_request_revision",
  "opportunity",
  "opportunity_stage_history",
  "opportunity_value",
  "outcome",
  "feedback",
  "qualification_event",
  "opportunity_cursor",
  "crm_link",
  "crm_push",
];
const ANALYTICS_TABLES = [
  "experiment",
  "experiment_revision",
  "experiment_cohort_member",
  "experiment_observation",
  "experiment_decision",
  "analytics_fact",
  "analytics_account",
  "analytics_cursor",
  "kpi_target",
  "saved_report",
];

const MODULES = [
  { name: "opportunities", own: OPPORTUNITY_TABLES },
  { name: "analytics", own: ANALYTICS_TABLES },
] as const;

describe("the pipeline and analytics module boundaries", () => {
  it("never lets opportunities import analytics", () => {
    for (const f of files(join(src, "modules/opportunities"))) {
      expect(read(f), relative(src, f)).not.toMatch(/from "\.\.\/analytics\//);
    }
  });
  it("lets neither module import intent, and nothing but the composition import analytics", () => {
    for (const m of MODULES) {
      for (const f of files(join(src, "modules", m.name))) {
        expect(read(f), relative(src, f)).not.toMatch(/from "\.\.\/intent\//);
      }
    }
    const allowed = ["app.ts", "main.ts", "pipeline-stack.ts", "worker/pipeline-handlers.ts"];
    const importers = files(src)
      .filter((f) => !f.includes("/modules/analytics/"))
      .filter((f) => /from "[^"]*modules\/analytics\/|from "\.\.\/analytics\//.test(read(f)))
      .map((f) => relative(src, f));
    for (const i of importers) expect(allowed, i).toContain(i);
  });
  it("imports other modules only through their index", () => {
    for (const m of MODULES) {
      for (const f of files(join(src, "modules", m.name))) {
        const deep = [...read(f).matchAll(/from "\.\.\/([a-z-]+)\/([a-z-]+)\.js"/g)].filter(
          (x) => x[2] !== "index",
        );
        expect(
          deep.map((x) => x[0]),
          relative(src, f),
        ).toEqual([]);
      }
    }
  });
  it("writes only its own tables", () => {
    for (const m of MODULES) {
      for (const f of files(join(src, "modules", m.name))) {
        for (const x of read(f).matchAll(
          /\b(?:INSERT(?: OR \w+)? INTO|UPDATE|DELETE FROM)\s+([a-z_]+)/g,
        )) {
          expect([...m.own, ...SHARED], `${relative(src, f)}: ${x[0]}`).toContain(x[1]);
        }
      }
    }
  });
  it("keeps the pure rules free of model and provider code", () => {
    for (const d of ["pipeline", "experiments", "analytics"]) {
      for (const f of files(join(domainSrc, d))) {
        expect(read(f), relative(domainSrc, f)).not.toMatch(
          /@gtm\/(ai-contracts|providers)|packages\/(ai-contracts|providers)/,
        );
      }
    }
  });
});
