import type { SqliteDatabase } from "@gtm/db";
import type { AppConfig } from "./config/index.js";
import type { HypothesisService } from "./modules/hypotheses/index.js";
import {
  IntentActions,
  IntentEvaluator,
  IntentNightly,
  IntentRequests,
  IntentStateBuilder,
  IntentWatcher,
} from "./modules/intent/index.js";
import type { LlmGateway } from "./modules/providers/index.js";
import type { PhiNotifier } from "./platform/events/phi-notifier.js";
import type { RoutingStack } from "./routing-stack.js";

// Composition of the intent module (feature 011, task T013): the state builder over the owning modules' public
// reads (routing and capacity through feature 006's stack), evaluation with the assistant (off unless
// `INTENT_AI` is on) or the fixed fallback, the queue and decisions, the watcher and the nightly run.

export interface IntentStackOptions {
  db: SqliteDatabase;
  config: AppConfig;
  routing: RoutingStack;
  /** Feature 005's capacity answer (the watcher's capacity check); without it only events re-evaluate. */
  capacity?: { statusIn(tx: import("@gtm/db").Tx, offerId: string, at: Date): { state: string } };
  hypotheses: HypothesisService;
  /** The shared LLM gateway; without it the assistant is off whatever `INTENT_AI` says. */
  gateway?: LlmGateway;
  notifier?: PhiNotifier;
  /** Overrides `INTENT_AI` (tests). */
  ai?: boolean;
  now?: () => Date;
}

export function buildIntentStack(o: IntentStackOptions) {
  const now = o.now ?? (() => new Date());
  const builder = new IntentStateBuilder({
    db: o.db,
    routing: o.routing.builder,
    ruleSets: o.routing.ruleSets,
    supportedMinBand: o.config.routing.supportedMinBand,
    hypotheses: o.hypotheses,
    consent: o.routing.ports,
  });
  const evaluator = new IntentEvaluator(o.db, builder, {
    gateway: o.gateway ?? null,
    enabled: o.ai ?? o.config.intent.ai,
    capMicros: o.config.intent.aiCapMicros,
    notifier: o.notifier,
  });
  const actions = new IntentActions(o.db);
  const watcher = new IntentWatcher(
    o.db,
    evaluator,
    { batchSeconds: o.config.intent.batchSeconds },
    now,
    o.capacity,
  );
  const nightly = new IntentNightly(o.db, evaluator, now);
  const requests = new IntentRequests(o.db, evaluator, actions, watcher);
  return { builder, evaluator, actions, watcher, nightly, requests };
}

export type IntentStack = ReturnType<typeof buildIntentStack>;
