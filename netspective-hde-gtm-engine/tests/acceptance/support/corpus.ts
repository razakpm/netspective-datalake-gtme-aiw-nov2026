import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Corpus loading for the guardrail regression suite (feature 014). The corpora are the fixtures the
// owning features agreed; the suite replays them, it does not copy them.
export const FIXTURES = join(import.meta.dirname, "..", "..", "fixtures");
export const readJson = <T>(...parts: string[]): T =>
  JSON.parse(readFileSync(join(FIXTURES, ...parts), "utf8")) as T;
export const listJson = (dir: string): string[] =>
  readdirSync(join(FIXTURES, dir)).filter((f) => f.endsWith(".json"));

/** A corpus must list each sample once (a sample both prohibited and benign is listed once, with the winning rule). */
export function assertUniqueIds(corpus: string, ids: string[]): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw new Error(`corpus ${corpus}: duplicate sample id ${id}`);
    seen.add(id);
  }
}
