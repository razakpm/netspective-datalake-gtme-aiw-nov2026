import type { SqliteDatabase } from "@gtm/db";
import { FakeCrm, type CrmProvider } from "@gtm/providers";
import type { AppConfig } from "./config/index.js";
import {
  AnalyticsIngest,
  ExperimentService,
  KpiService,
  ReportService,
  type CapacityLike,
} from "./modules/analytics/index.js";
import {
  CrmSync,
  OpportunityWatcher,
  OutcomeService,
  PipelineReader,
  PipelineService,
} from "./modules/opportunities/index.js";

/** The pipeline settings (`config.pipeline`). */
export type PipelineSettings = AppConfig["pipeline"];

// Composition of the pipeline, experiments and analytics (feature 012, task T013). This is the skeleton: it
// composes only what exists at this point, and each story adds its own parts to it (T023 the watcher and T024 the
// pipeline routes, T031 the experiments, T042 the ingestion, T044 the analytics routes, T051 the CRM push), so
// nothing is composed twice. Neither module reaches `intent`; both read other modules through their public index.

export interface PipelineStackOptions {
  db: SqliteDatabase;
  settings: PipelineSettings;
  /** Feature 005's capacity answer, for the capacity KPI (without it that figure is left out). */
  capacity?: CapacityLike;
  /** Overrides the provider chosen by `CRM_PROVIDER` (tests). `none` sends nothing; no real adapter exists yet. */
  crm?: CrmProvider | null;
  now?: () => Date;
}

export function buildPipelineStack(o: PipelineStackOptions) {
  const now = o.now ?? (() => new Date());
  // `none` sends nothing; `fake` is for tests and development (open question #15: no real adapter yet).
  const crm: CrmProvider | null =
    o.crm !== undefined ? o.crm : o.settings.crmProvider === "fake" ? new FakeCrm() : null;
  const crmSync = new CrmSync(o.db, crm, o.settings.crmMaxAttempts, now);
  const pipeline = new PipelineService(o.db, crmSync.hooks);
  const reader = new PipelineReader(o.db);
  const outcomes = new OutcomeService(o.db, crmSync.hooks);
  const watcher = new OpportunityWatcher(o.db, crmSync.hooks, now);
  const experiments = new ExperimentService(o.db);
  const ingest = new AnalyticsIngest(o.db, now);
  const kpis = new KpiService(o.db, ingest, { capacity: o.capacity });
  const reports = new ReportService(o.db, kpis, ingest);
  return {
    db: o.db,
    settings: o.settings,
    now,
    pipeline,
    outcomes,
    reader,
    watcher,
    experiments,
    ingest,
    kpis,
    reports,
    crm,
    crmSync,
  };
}

export type PipelineStack = ReturnType<typeof buildPipelineStack>;
