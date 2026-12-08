import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// A contract change must be followed by `pnpm --filter @gtm/web generate:api` (research R-03).
const generatedDir = resolve(import.meta.dirname, "../src/lib/api/generated");
const generatorPath = "../scripts/generate-api.mjs";

describe("generated API types", () => {
  it("match the OpenAPI contracts they are generated from", async () => {
    const { generateAll } = (await import(/* @vite-ignore */ generatorPath)) as {
      generateAll: () => Promise<Record<string, string>>;
    };
    const fresh = await generateAll();
    const committed = readdirSync(generatedDir)
      .filter((f) => f.endsWith(".d.ts"))
      .sort();
    expect(committed).toEqual(Object.keys(fresh).sort());
    const stale = Object.entries(fresh)
      .filter(([name, text]) => readFileSync(resolve(generatedDir, name), "utf8") !== text)
      .map(([name]) => name);
    expect(stale).toEqual([]);
  }, 60_000);
});
