// Public entry point of the intent module (feature 011). Nothing else imports this module (research R-01): only
// the composition root, the worker handlers and the intent stack do.
export {
  IntentStateBuilder,
  assessmentOf,
  type BuiltState,
  type StateBuilderDeps,
} from "./state-builder.js";
export {
  IntentEvaluator,
  allowedJson,
  type EvaluateOptions,
  type EvaluationResult,
} from "./evaluate.js";
export { chooseWithAssistant, type ReasoningDeps } from "./reasoning.js";
export { IntentActions, type ActionDetail } from "./actions.js";
export { IntentWatcher, WATCHED_EVENT_TYPES } from "./watcher.js";
export { IntentNightly, nightlyDue } from "./nightly.js";
export { IntentRequests } from "./requests.js";
export { registerIntentRoutes, type IntentRouteDeps } from "./routes.js";

export const INTENT_WATCH_QUEUE = "intent.watch";
export const INTENT_NIGHTLY_QUEUE = "intent.nightly";
