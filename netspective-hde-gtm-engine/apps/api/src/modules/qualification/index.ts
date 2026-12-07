// Public entry point of the qualification module (feature 008). Other modules import only this file or react
// to its domain events. The opportunities module reads from here; nothing here imports opportunities.
export { QualificationService, OpenSchema, ProblemStatementSchema } from "./service.js";
export { EvidenceService, EvidenceSchema, FlagSchema } from "./evidence.js";
export { FactService, RecordFactSchema, ConfirmFactSchema } from "./facts.js";
export { EvaluationService, evaluationDto, type EvaluationDto } from "./evaluation.js";
export {
  QualificationReader,
  type FundingSignals,
  ListFilterSchema,
  type QualificationDetailDto,
  type QualificationSummaryDto,
  type OutcomeDto,
} from "./read.js";
export { RuleService, ProposeRulesSchema, type SqlRuleDto, type SqlAnswerDto } from "./rules.js";
export { OutcomeService, OutcomeSchema } from "./outcome.js";
export {
  ScopingService,
  ScopingCallSchema,
  type DueItemDto,
  type ScopingSettings,
} from "./scoping.js";
export {
  qualificationRecord,
  latestEvaluation,
  currentOutcome,
  type QualificationRecord,
  type LatestEvaluation,
} from "./public-read.js";
export {
  AssistantService,
  RequestAssessmentSchema,
  AcceptSchema,
  type AssessmentDto,
} from "./assistant.js";
export { registerQualificationRoutes, type QualificationRouteDeps } from "./routes.js";
export { qualificationFacts } from "./engagement-read.js";
export {
  accountQualification,
  accountOfScopeRequest,
  type IntentQualificationFacts,
} from "./intent-read.js";
export {
  qualificationSource,
  factVersions,
  outcomesOf,
  evaluationsOf,
  scopingCallsOfAccount,
  scopeRequestsOfAccount,
  qualificationsOfAccount,
  isBuyerSideEvidence,
  type QualificationSource,
  type FactVersion,
} from "./pipeline-read.js";
