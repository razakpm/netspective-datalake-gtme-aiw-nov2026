import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Feature 008 task T003 (research R-01, constitution IX and XVI): the module flow is one way. `opportunities`
// reads `qualification`; `qualification` never imports `opportunities`; `workshops` imports neither; and the
// pure rule modules import no model or provider code. The entry-point lint (eslint.config.js) already holds
// every module to the others' public index.
const modules = join(import.meta.dirname, "../src/modules");
const sources = (module: string): { file: string; text: string }[] =>
  readdirSync(join(modules, module))
    .filter((f) => f.endsWith(".ts"))
    .map((f) => ({ file: `${module}/${f}`, text: readFileSync(join(modules, module, f), "utf8") }));
const importing = (module: string, other: string) =>
  sources(module)
    .filter((s) => new RegExp(`from "\\.\\./${other}/`).test(s.text))
    .map((s) => s.file);

describe("the module flow", () => {
  it("lets opportunities read qualification and never the reverse", () => {
    expect(importing("opportunities", "qualification").length).toBeGreaterThan(0);
    expect(importing("qualification", "opportunities")).toEqual([]);
  });
  it("lets workshops import neither", () => {
    expect(importing("workshops", "qualification")).toEqual([]);
    expect(importing("workshops", "opportunities")).toEqual([]);
  });
  it("imports another module only through its public index", () => {
    for (const module of ["qualification", "opportunities"]) {
      for (const s of sources(module)) {
        const deep = [...s.text.matchAll(/from "\.\.\/([a-z-]+)\/([a-z-]+)\.js"/g)].filter(
          (m) => m[2] !== "index",
        );
        expect(
          deep.map((m) => m[0]),
          s.file,
        ).toEqual([]);
      }
    }
  });
});

describe("the pure rules", () => {
  it("import no model, provider or AI contract code", () => {
    const domain = join(import.meta.dirname, "../../../packages/domain/src/qualification");
    for (const f of readdirSync(domain).filter((n) => n.endsWith(".ts"))) {
      const text = readFileSync(join(domain, f), "utf8");
      expect(text, f).not.toMatch(
        /@gtm\/(ai-contracts|providers)|packages\/(ai-contracts|providers)/,
      );
    }
  });
});
