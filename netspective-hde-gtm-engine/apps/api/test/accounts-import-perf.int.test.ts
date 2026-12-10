import { afterEach, beforeEach, expect, it } from "vitest";
import { buildIdentityFixture, type IdentityFixture } from "../test-support/identity-fixture.js";

// Feature 002 tasks T087 / T101, SC-004: a file of 500 synthetic organisations is imported and fully
// reported well inside 5 minutes, and every rejected row carries a reason code. The names, domains and
// notes are generated placeholders on the reserved .example domain; no real organisation appears.
const TYPES = ["health_information_exchange", "health_system", "payer", "medtech", "other"];
const WORDS = [
  "Alder",
  "Birch",
  "Cedar",
  "Dogwood",
  "Elm",
  "Fir",
  "Gum",
  "Hazel",
  "Ivy",
  "Juniper",
];

function syntheticFile(rows: number): string {
  const lines = ["name,aliases,domains,type,geography,notes,staffed_beds"];
  for (let i = 0; i < rows; i++) {
    const a = WORDS[i % 10]!;
    const b = WORDS[Math.floor(i / 10) % 10]!;
    const c = WORDS[Math.floor(i / 100) % 10]!;
    // Every 50th row is invalid (unknown type) so the report must carry reasons.
    const type = i % 50 === 49 ? "not_a_type" : TYPES[i % TYPES.length]!;
    lines.push(
      `${a} ${b} ${c} Synthetic Org ${i},,org-${i}.example,${type},Region ${i % 7},Generated row ${i}.,`,
    );
  }
  return `${lines.join("\n")}\n`;
}

let fx: IdentityFixture;
let token: string;
beforeEach(async () => {
  fx = await buildIdentityFixture();
  token = (await fx.makeUser("operator@example.org", ["gtm_operator"])).token;
});
afterEach(async () => {
  await fx.app.close();
});

it("imports and reports 500 organisations well inside 5 minutes (SC-004)", async () => {
  const started = performance.now();
  const res = await fx.app.inject({
    method: "POST",
    url: "/api/v1/accounts/import",
    headers: {
      authorization: `Bearer ${token}`,
      "idempotency-key": "perf-500-organisations",
      "content-type": "text/csv",
    },
    payload: syntheticFile(500),
  });
  const elapsedMs = performance.now() - started;
  expect(res.statusCode).toBe(201);
  const run = res.json() as {
    rowCount: number;
    rows: { outcome: string; reasonCodes: string[] }[];
  };
  expect(run.rowCount).toBe(500);
  expect(run.rows).toHaveLength(500);
  const rejected = run.rows.filter((r) => r.outcome === "rejected");
  expect(rejected).toHaveLength(10);
  for (const r of rejected) expect(r.reasonCodes.length).toBeGreaterThan(0);
  // SC-004 allows 5 minutes; a regression is flagged long before that.
  expect(elapsedMs).toBeLessThan(60_000);
  console.info(`PERF 500-organisation import and report: ${Math.round(elapsedMs)} ms`);
}, 120_000);
