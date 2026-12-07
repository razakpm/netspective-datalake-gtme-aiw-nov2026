import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// Feature 012 task T059: every operation in contracts/pipeline.openapi.yaml (26) has at least one test that validates a real
// response against it, and every operation id is unique.
const root = join(import.meta.dirname, "../../../..");
const doc = parse(
  readFileSync(
    join(root, "specs/012-pipeline-experiments-analytics/contracts/pipeline.openapi.yaml"),
    "utf8",
  ),
) as { paths: Record<string, Record<string, { operationId?: string }>> };
const operations = Object.entries(doc.paths).flatMap(([path, item]) =>
  Object.entries(item)
    .filter(([method]) => ["get", "post", "put", "patch", "delete"].includes(method))
    .map(([method, op]) => ({ path, method, id: op.operationId ?? `${method} ${path}` })),
);
const files = ["pipeline", "experiments", "analytics"].map((n) =>
  readFileSync(join(import.meta.dirname, `${n}.contract.test.ts`), "utf8"),
);
const covered = new Set(
  files.flatMap((text) =>
    [...text.matchAll(/conforms\(\s*"([^"]+)",\s*"(get|post|put|patch|delete)"/g)].map(
      (m) => `${m[2]} ${m[1]}`,
    ),
  ),
);

describe("the pipeline contract", () => {
  it("has 26 operations with unique ids", () => {
    expect(operations).toHaveLength(26);
    expect(new Set(operations.map((o) => o.id)).size).toBe(26);
  });
  it("is checked against a real response for every operation", () => {
    const missing = operations
      .filter((o) => !covered.has(`${o.method} ${o.path}`))
      .map((o) => o.id);
    expect(missing).toEqual([]);
  });
});
