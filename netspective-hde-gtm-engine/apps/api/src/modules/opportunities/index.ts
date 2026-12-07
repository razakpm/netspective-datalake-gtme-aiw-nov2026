// Public entry point of the opportunities module (feature 008): scope requests for a paid engagement. Other
// modules import only this file or react to its domain events. This module reads from qualification; the
// qualification module never imports it.
export {
  ScopeRequestService,
  CreateScopeSchema,
  ReviseScopeSchema,
  WithdrawSchema,
  type ScopeRequestDto,
  type ScopeRevisionDto,
} from "./scope-requests.js";
export { registerOpportunityRoutes, type OpportunityRouteDeps } from "./routes.js";
export { checkFreeText, freeTextProblems } from "./text-check.js";
export {
  PipelineService,
  OpenSchema,
  MoveSchema,
  ValueSchema,
  OutcomeInputSchema,
  type PipelineHooks,
  type OutcomeInput,
} from "./pipeline.js";
export {
  PipelineReader,
  detailIn,
  opportunityDto,
  openOpportunityOfAccount,
  outcomeSource,
  currentValueTotals,
  outcomesForHypothesis,
  type OpportunityDto,
  type OpportunityDetailDto,
  type ValueDto,
} from "./pipeline-read.js";
export { OpportunityWatcher, OPPORTUNITIES_WATCH_QUEUE, WATCHED_EVENT_TYPES } from "./watcher.js";
export { registerPipelineRoutes, type PipelineRouteDeps } from "./pipeline-routes.js";
export { systemActor } from "./pipeline-actor.js";
export { auditChange, notFound, refuse, requireHuman } from "./pipeline-actor.js";
export { OutcomeService, CorrectionSchema, FeedbackSchema, resolveHypotheses } from "./outcomes.js";
export { CrmSync, CRM_PUSH_QUEUE, type CrmPushDto } from "./crm-sync.js";
