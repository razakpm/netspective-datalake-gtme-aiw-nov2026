import { expect } from "vitest";
import type { AcceptanceStack } from "./stack.js";

// Cross-feature assertions for Scenarios A to C (FR-010): every recommendation traces to its evidence in at
// most the reads a person would make (recommendation, hypothesis, signal with its source), and the outcome
// shows up in analytics with its filters. Nothing here decides anything; it only reads.

export interface TraceProblem {
  recommendationId: string;
  problem: string;
}

/**
 * A recommendation made on a hypothesis must trace: recommendation -> accepted hypothesis -> supporting signal
 * with a source and a date. A recommendation from a download traces to the account's stored fit assessment.
 */
export function recommendationTraceProblems(
  stack: AcceptanceStack,
  accountId: string,
): TraceProblem[] {
  const raw = stack.fx.db.raw;
  const problems: TraceProblem[] = [];
  const recs = raw
    .prepare(
      "SELECT id, outcome, trigger, explanation, matched_json FROM offer_recommendation WHERE account_id = ?",
    )
    .all(accountId) as {
    id: string;
    outcome: string;
    trigger: string;
    explanation: string;
    matched_json: string;
  }[];
  for (const r of recs) {
    const add = (problem: string) => problems.push({ recommendationId: r.id, problem });
    if (r.explanation.trim().length === 0) add("no explanation");
    if (r.outcome !== "offer") continue;
    if (JSON.parse(r.matched_json).length === 0) add("no matched rule named");
    if (r.trigger === "offer5_download") {
      const fit = raw
        .prepare("SELECT 1 FROM icp_fit_assessment WHERE account_id = ?")
        .get(accountId);
      if (!fit) add("no stored fit assessment behind the download follow-up");
      continue;
    }
    const supporting = raw
      .prepare(
        `SELECT s.source_ref, s.observed_at FROM account_hypothesis h
           JOIN hypothesis_evidence e ON e.hypothesis_id = h.id AND e.role = 'supporting'
           JOIN signal s ON s.id = e.signal_id
          WHERE h.account_id = ? AND h.acceptance = 'accepted'`,
      )
      .all(accountId) as { source_ref: string; observed_at: string }[];
    if (supporting.length === 0) add("no accepted hypothesis with a supporting signal");
    for (const s of supporting) {
      if (!s.source_ref) add("a supporting signal has no source");
      if (!s.observed_at) add("a supporting signal has no date");
    }
  }
  return problems;
}

export function expectRecommendationsTrace(stack: AcceptanceStack, accountId: string): void {
  const problems = recommendationTraceProblems(stack, accountId);
  expect(
    problems,
    `recommendations that do not trace to evidence: ${JSON.stringify(problems)}`,
  ).toEqual([]);
}

/** The analytics funnel values (after a refresh) for a window around the fixture clock, with the filters echoed. */
export async function funnelValues(
  stack: AcceptanceStack,
  funnel: "offer1" | "offer5" | "offer6",
): Promise<{ values: Record<string, number>; filters: { icp: string; offer: string } }> {
  const as = stack.as("executive");
  const refreshed = await as("POST", "/analytics/refresh", {});
  expect(refreshed.status, refreshed.body).toBeLessThan(300);
  const from = new Date(stack.fx.clock.now.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
  const to = new Date(stack.fx.clock.now.getTime() + 2 * 86_400_000).toISOString().slice(0, 10);
  const res = await as("GET", `/analytics/offers?from=${from}&to=${to}`);
  expect(res.status, res.body).toBe(200);
  const body = res.json<{
    filters: { icp: string; offer: string };
    funnels: Record<string, { key: string; value: number | null }[]>;
  }>();
  return {
    filters: body.filters,
    values: Object.fromEntries((body.funnels[funnel] ?? []).map((s) => [s.key, s.value ?? 0])),
  };
}

export async function expectFunnel(
  stack: AcceptanceStack,
  funnel: "offer1" | "offer5" | "offer6",
  expected: Record<string, number>,
): Promise<void> {
  const { values, filters } = await funnelValues(stack, funnel);
  expect(filters).toMatchObject({ icp: "all", offer: "all" });
  for (const [key, want] of Object.entries(expected)) {
    expect(values[key], `analytics ${key}`).toBe(want);
  }
}
