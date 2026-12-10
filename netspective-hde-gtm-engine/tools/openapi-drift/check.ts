import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { compare, contractOperations, loadBaseline } from "./drift.js";
import { servedOperations } from "./served.js";

// CLI: `pnpm openapi:drift`. Exits 1 on a new gap or a stale baseline entry. `--list` prints every gap.
const served = await servedOperations();
const report = compare(served, contractOperations(), loadBaseline());
if (process.argv.includes("--write-current")) {
  writeFileSync(
    join(import.meta.dirname, "current.json"),
    JSON.stringify({ missing: report.missing, undocumented: report.undocumented }, null, 2),
  );
}
if (process.argv.includes("--list")) {
  console.log(
    JSON.stringify({ missing: report.missing, undocumented: report.undocumented }, null, 2),
  );
}
const problems = [
  ...report.newMissing.map((k) => `in a contract but not served: ${k}`),
  ...report.newUndocumented.map((k) => `served but in no contract: ${k}`),
  ...report.staleBaseline.map((k) => `baseline entry is no longer a gap (remove it): ${k}`),
];
if (problems.length > 0) {
  console.error(`OpenAPI drift:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
// Exit explicitly: the in-process fake identity provider would otherwise keep the process alive.
console.log(
  `OpenAPI drift check passed (${report.missing.length + report.undocumented.length} known gaps in baseline).`,
);
process.exit(0);
