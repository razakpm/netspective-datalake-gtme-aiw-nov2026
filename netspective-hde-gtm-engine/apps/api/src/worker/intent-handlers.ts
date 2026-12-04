import type { IntentStack } from "../intent-stack.js";
import { INTENT_NIGHTLY_QUEUE, INTENT_WATCH_QUEUE } from "../modules/intent/index.js";
import type { HandlerRegistry } from "./registry.js";

// Worker handlers for feature 011. Both are idempotent: the watcher reads from a cursor and evaluates each pending
// account once; the nightly run expires nothing twice and evaluates an unassessed account once.
export function registerIntentHandlers(
  registry: HandlerRegistry,
  deps: { stack: IntentStack },
): void {
  registry.register(INTENT_WATCH_QUEUE, async () => {
    await deps.stack.watcher.run();
  });
  registry.register(INTENT_NIGHTLY_QUEUE, async () => {
    await deps.stack.nightly.run();
  });
}
