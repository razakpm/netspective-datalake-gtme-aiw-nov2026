import { afterEach, describe, expect, it } from "vitest";
import { intentSeed } from "../../../apps/api/test-support/intent-http-flow.js";
import { expectFunnel, recommendationTraceProblems } from "../support/cross-feature.js";
import { owned } from "../support/owner.js";
import { freshStack, type AcceptanceStack } from "../support/stack.js";

// FR-010: the cross-feature checks used by Scenarios A to C (traceability and analytics) must be able to fail.
// Scenarios A, B and C call them at their end; here a broken chain and a wrong count are shown to be caught.
let stack: AcceptanceStack;
afterEach(async () => {
  await (stack as AcceptanceStack | undefined)?.close();
});

describe(owned("014 FR-010", "cross-feature checks"), () => {
  it("a recommendation with a supporting signal that has no source is reported as not tracing", () => {
    // hypothesis_evidence is append-only in the product, so the broken chain is presented to the helper as rows.
    const rows = (sql: string) =>
      sql.includes("FROM offer_recommendation")
        ? [
            {
              id: "rec-1",
              outcome: "offer",
              trigger: "operator",
              explanation: "Because.",
              matched_json: '["rule-a"]',
            },
          ]
        : sql.includes("FROM account_hypothesis")
          ? [{ source_ref: "", observed_at: "2026-06-01T00:00:00Z" }]
          : [];
    const fake = {
      fx: {
        db: { raw: { prepare: (sql: string) => ({ all: () => rows(sql), get: () => undefined }) } },
      },
    } as unknown as AcceptanceStack;
    expect(recommendationTraceProblems(fake, "acc-x").map((p) => p.problem)).toEqual([
      "a supporting signal has no source",
    ]);
    const none = {
      fx: {
        db: {
          raw: {
            prepare: (sql: string) => ({
              all: () => (sql.includes("FROM account_hypothesis") ? [] : rows(sql)),
              get: () => undefined,
            }),
          },
        },
      },
    } as unknown as AcceptanceStack;
    expect(recommendationTraceProblems(none, "acc-x").map((p) => p.problem)).toContain(
      "no accepted hypothesis with a supporting signal",
    );
  });

  it("a recommendation with a real chain traces", async () => {
    stack = await freshStack();
    const river = intentSeed(stack.fx).org("riverbend");
    const res = await stack.as("operator")(
      "POST",
      `/accounts/${river.accountId}/offer-recommendations`,
      {},
    );
    expect(res.status, res.body).toBe(201);
    expect(recommendationTraceProblems(stack, river.accountId)).toEqual([]);
  });

  it("a funnel count that disagrees with the owning records fails by key", async () => {
    stack = await freshStack();
    await expect(expectFunnel(stack, "offer1", { "offer1.held": 1 })).rejects.toThrow(
      /analytics offer1\.held/,
    );
  });
});
