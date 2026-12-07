import type { PipelineStack } from "../pipeline-stack.js";
import { ANALYTICS_INGEST_QUEUE } from "../modules/analytics/index.js";
import { CRM_PUSH_QUEUE, OPPORTUNITIES_WATCH_QUEUE } from "../modules/opportunities/index.js";
import type { HandlerRegistry } from "./registry.js";

// Worker handlers for feature 012. The registry starts empty; each story registers its own, all idempotent:
// `opportunities.watch` (T023), `analytics.ingest` (T042) and `crm.push` (T051, only when a provider is configured).
export function registerPipelineHandlers(
  registry: HandlerRegistry,
  deps: { stack: PipelineStack },
): void {
  registry.register(OPPORTUNITIES_WATCH_QUEUE, async () => {
    deps.stack.watcher.run();
  });
  registry.register(ANALYTICS_INGEST_QUEUE, async () => {
    deps.stack.ingest.run();
  });
  registry.register(CRM_PUSH_QUEUE, async () => {
    await deps.stack.crmSync.run();
  });
}
