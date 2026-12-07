// Public entry point of the analytics module (feature 012): experiments, the fact ledger, KPIs, targets and saved
// reports. It may import `opportunities` (which never imports it) and never imports `intent`.
export {
  ExperimentService,
  type ExperimentDto,
  type EvaluationDto,
  type CriterionDto,
} from "./experiments.js";
export { AnalyticsIngest, ANALYTICS_INGEST_QUEUE } from "./ingest.js";
export { KpiService, type FigureDto, type TargetDto, type CapacityLike } from "./kpis.js";
export { ReportService, type SavedReportDto } from "./reports.js";
export { buildSnapshot, contactability, OFFER_1 } from "./experiment-snapshot.js";
export { registerAnalyticsRoutes, type AnalyticsRouteDeps } from "./routes.js";
