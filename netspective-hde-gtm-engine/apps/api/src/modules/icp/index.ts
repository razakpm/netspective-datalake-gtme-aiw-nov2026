// Public entry point of the icp module (feature 002 slice built in feature 006). Other modules import
// only this file or react to its domain events.
export { IcpService, currentFit, type AssessResult, type FitSummary } from "./assessments.js";
export { evidenceFor, type EvidenceRecord } from "./evidence.js";
export { activeDefinitions, type ActiveDefinition } from "./repository.js";
export { latestFitAssessments } from "./intent-read.js";
export { registerIcpRoutes, latestOverride, type IcpRouteDeps } from "./routes.js";
export { accountViewHooks, priorityEligibleWithOverride } from "./account-views.js";
