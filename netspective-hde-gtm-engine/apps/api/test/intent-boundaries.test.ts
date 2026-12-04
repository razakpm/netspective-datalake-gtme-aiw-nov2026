import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Feature 011 task T003 (research R-01): `intent` is a leaf. Nothing but the composition imports it; it imports
// other modules only through their public index; it writes only its own tables; its pure rules import no model
// or provider code.
const src = join(import.meta.dirname, "../src");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") ? [p] : [];
  });
const ALLOWED_IMPORTERS = ["app.ts", "intent-stack.ts", "main.ts", "worker/intent-handlers.ts"];
const OWN_TABLES = [
  "intent_assessment",
  "next_best_action",
  "nba_decision",
  "intent_cursor",
  "intent_pending",
  "audit_event",
  "outbox_event",
  "ai_invocation",
];

describe("the intent module boundary", () => {
  it("is imported only by the composition", () => {
    const importers = files(src)
      .filter((f) => !f.includes("/modules/intent/"))
      .filter((f) =>
        /from "[^"]*modules\/intent\/|from "\.\.\/intent\//.test(readFileSync(f, "utf8")),
      )
      .map((f) => relative(src, f));
    expect(importers.sort()).toEqual([...ALLOWED_IMPORTERS].sort());
  });
  it("imports other modules only through their index", () => {
    for (const f of files(join(src, "modules/intent"))) {
      const deep = [
        ...readFileSync(f, "utf8").matchAll(/from "\.\.\/([a-z-]+)\/([a-z-]+)\.js"/g),
      ].filter((m) => m[2] !== "index");
      expect(
        deep.map((m) => m[0]),
        f,
      ).toEqual([]);
    }
  });
  it("writes only its own tables", () => {
    for (const f of files(join(src, "modules/intent"))) {
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(
        /\b(?:INSERT(?: OR \w+)? INTO|UPDATE|DELETE FROM)\s+([a-z_]+)/g,
      )) {
        expect(OWN_TABLES, `${relative(src, f)}: ${m[0]}`).toContain(m[1]);
      }
    }
  });
  it("keeps the pure rules free of model and provider code", () => {
    const domain = join(import.meta.dirname, "../../../packages/domain/src/intent");
    for (const f of readdirSync(domain).filter((n) => n.endsWith(".ts"))) {
      expect(readFileSync(join(domain, f), "utf8"), f).not.toMatch(
        /@gtm\/(ai-contracts|providers)|packages\/(ai-contracts|providers)/,
      );
    }
  });
});
