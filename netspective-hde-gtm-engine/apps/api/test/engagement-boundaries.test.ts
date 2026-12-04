import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Feature 010 task T003 (research R-01): `workshops` and `qualification` import `engagement`, so
// `engagement` never imports them (their facts come through ports); `campaigns` never imports
// `engagement`; and the pure rules import no model or provider code.
const modules = join(import.meta.dirname, "../src/modules");
const sources = (module: string): { file: string; text: string }[] => {
  const dir = join(modules, module);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => ({ file: `${module}/${f}`, text: readFileSync(join(dir, f), "utf8") }));
};
const importing = (module: string, other: string) =>
  sources(module)
    .filter((s) => new RegExp(`from "\\.\\./${other}/`).test(s.text))
    .map((s) => s.file);

describe("the module flow", () => {
  it("never lets engagement import workshops or qualification", () => {
    expect(importing("engagement", "workshops")).toEqual([]);
    expect(importing("engagement", "qualification")).toEqual([]);
  });
  it("never lets campaigns import engagement", () => {
    expect(importing("campaigns", "engagement")).toEqual([]);
  });
  it("imports another module only through its public index", () => {
    for (const s of sources("engagement")) {
      const deep = [...s.text.matchAll(/from "\.\.\/([a-z-]+)\/([a-z-]+)\.js"/g)].filter(
        (m) => m[2] !== "index",
      );
      expect(
        deep.map((m) => m[0]),
        s.file,
      ).toEqual([]);
    }
  });
});

describe("the pure rules", () => {
  it("import no model, provider or AI contract code", () => {
    for (const area of ["webhooks", "replies", "engagement"]) {
      const domain = join(import.meta.dirname, `../../../packages/domain/src/${area}`);
      for (const f of readdirSync(domain).filter((n) => n.endsWith(".ts"))) {
        const text = readFileSync(join(domain, f), "utf8");
        expect(text, f).not.toMatch(
          /@gtm\/(ai-contracts|providers)|packages\/(ai-contracts|providers)/,
        );
      }
    }
  });
});
