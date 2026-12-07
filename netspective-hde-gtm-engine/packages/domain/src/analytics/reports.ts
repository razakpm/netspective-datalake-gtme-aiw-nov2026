import type { KpiGroupKey } from "./kpis.js";

// The eight saved-report definitions (FR-031, research R-11), one per learning question. Pure: a report names the KPI
// groups it runs and shapes the figures (and a little extra data from the owning modules) into rows. The names, questions
// and columns are labelled hypotheses (open question #61).

export const REPORT_KEYS = [
  "icp_to_scoping",
  "hypotheses_verdicts",
  "signals_before_held",
  "loss_defer_reasons",
  "time_in_stage",
  "cost_per_held_session",
  "targets_vs_actuals",
  "nba_to_sessions",
] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

export interface ReportDefinition {
  key: ReportKey;
  name: string;
  question: string;
  columns: readonly string[];
  groups: readonly KpiGroupKey[];
}

export const REPORTS: Record<ReportKey, ReportDefinition> = {
  icp_to_scoping: {
    key: "icp_to_scoping",
    name: "ICP match to scoping",
    question: "Which ICP-matched accounts reach a session, and which reach scoping?",
    columns: ["step", "offer", "accounts"],
    groups: ["icp_acquisition", "offer1", "offer6"],
  },
  hypotheses_verdicts: {
    key: "hypotheses_verdicts",
    name: "Hypotheses validated and rejected",
    question: "How many hypotheses were validated, and how many were rejected?",
    columns: ["verdict", "hypotheses"],
    groups: ["icp_acquisition"],
  },
  signals_before_held: {
    key: "signals_before_held",
    name: "Signals before a held session",
    question: "Which approved signals were known before each session was held?",
    columns: ["workshop", "account", "session_date", "approved_signals_before"],
    groups: [],
  },
  loss_defer_reasons: {
    key: "loss_defer_reasons",
    name: "Loss and deferral reasons",
    question: "Why are opportunities lost or deferred?",
    columns: ["result", "reason", "opportunities"],
    groups: ["pipeline"],
  },
  time_in_stage: {
    key: "time_in_stage",
    name: "Time in stage",
    question: "How long do opportunities stay in each stage?",
    columns: ["stage", "median_days"],
    groups: ["pipeline"],
  },
  cost_per_held_session: {
    key: "cost_per_held_session",
    name: "Cost per held session",
    question: "What does a held session cost in model calls and engineer hours?",
    columns: ["measure", "value", "unit"],
    groups: ["operations"],
  },
  targets_vs_actuals: {
    key: "targets_vs_actuals",
    name: "Targets and actuals",
    question: "How do the conversions compare with their source targets?",
    columns: ["kpi", "actual", "target", "status", "reviewed_at"],
    groups: ["offer1", "offer6", "offer5"],
  },
  nba_to_sessions: {
    key: "nba_to_sessions",
    name: "Next best actions to sessions",
    question: "How many accepted invitations lead to a requested and a held session?",
    columns: ["step", "accounts"],
    groups: [],
  },
};

export interface FigureLike {
  key: string;
  label: string;
  value: number | null;
  display: string;
  unit: string;
  target: { value: number; status: string; reviewedAt: string } | null;
}
export type ReportRow = Record<string, string | number | null>;
export interface ReportExtra {
  hypothesisVerdicts?: { status: string; count: number }[];
  signalsBeforeHeld?: {
    workshopId: string;
    accountId: string;
    sessionDate: string;
    signals: number;
  }[];
  nbaToSessions?: { accepted: number; requested: number; held: number };
}

const stageOf = (key: string, prefix: string) => key.slice(prefix.length);

export function shapeReport(
  key: ReportKey,
  groups: Record<string, readonly FigureLike[]>,
  extra: ReportExtra = {},
): ReportRow[] {
  const g = (name: string) => groups[name] ?? [];
  const find = (name: string, k: string) => g(name).find((f) => f.key === k);
  switch (key) {
    case "icp_to_scoping": {
      const rows: ReportRow[] = [];
      const matched = find("icp_acquisition", "acquisition.icp_matched");
      if (matched) rows.push({ step: "ICP matched", offer: "all", accounts: matched.value });
      for (const [group, offer] of [
        ["offer1", "offer-1"],
        ["offer6", "offer-6"],
      ] as const) {
        for (const [step, label] of [
          ["requested", "Requested"],
          ["held", "Held"],
          ["scoping", "Scoping"],
        ] as const) {
          const f = find(group, `${group}.${step}`);
          if (f) rows.push({ step: label, offer, accounts: f.value });
        }
      }
      return rows;
    }
    case "hypotheses_verdicts":
      return (extra.hypothesisVerdicts ?? []).map((v) => ({
        verdict: v.status,
        hypotheses: v.count,
      }));
    case "signals_before_held":
      return (extra.signalsBeforeHeld ?? []).map((s) => ({
        workshop: s.workshopId,
        account: s.accountId,
        session_date: s.sessionDate,
        approved_signals_before: s.signals,
      }));
    case "loss_defer_reasons":
      return g("pipeline")
        .filter((f) => /^pipeline\.closed\.(lost|deferred)\.[a-z_]+$/.test(f.key))
        .map((f) => {
          const [result, reason] = stageOf(f.key, "pipeline.closed.").split(".") as [
            string,
            string,
          ];
          return { result, reason, opportunities: f.value };
        });
    case "time_in_stage":
      return g("pipeline")
        .filter((f) => f.key.startsWith("pipeline.days_in."))
        .map((f) => ({ stage: stageOf(f.key, "pipeline.days_in."), median_days: f.value }));
    case "cost_per_held_session": {
      const rows: ReportRow[] = [];
      for (const [k, measure] of [
        ["operations.ai_cost_per_held", "AI and research cost per held session"],
        ["operations.engineer_hours_per_held", "Engineer hours per held session"],
        ["operations.held_sessions", "Held sessions"],
      ] as const) {
        const f = find("operations", k);
        if (f) rows.push({ measure, value: f.value, unit: f.unit });
      }
      return rows;
    }
    case "targets_vs_actuals":
      return ["offer1", "offer6", "offer5"].flatMap((group) =>
        g(group)
          .filter((f) => f.unit === "percent")
          .map((f) => ({
            kpi: f.key,
            actual: f.value,
            target: f.target?.value ?? null,
            status: f.target?.status ?? "to be provided",
            reviewed_at: f.target?.reviewedAt ?? null,
          })),
      );
    case "nba_to_sessions": {
      const n = extra.nbaToSessions;
      return n
        ? [
            { step: "Invitations accepted", accounts: n.accepted },
            { step: "Session requested", accounts: n.requested },
            { step: "Session held", accounts: n.held },
          ]
        : [];
    }
  }
}
