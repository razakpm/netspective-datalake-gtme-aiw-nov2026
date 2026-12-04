import type { RepliesStack } from "../replies-stack.js";
import {
  PROCESS_QUEUE,
  PROJECT_QUEUE,
  REPLY_SEND_QUEUE,
  RETENTION_QUEUE,
} from "../modules/engagement/index.js";
import type { HandlerRegistry } from "./registry.js";

// Worker handlers for feature 010. Every handler is idempotent: processing an event twice changes nothing.
export function registerEngagementHandlers(
  registry: HandlerRegistry,
  deps: { stack: RepliesStack },
): void {
  registry.register(PROCESS_QUEUE, async (job) => {
    deps.stack.processor.process((job.payload as { eventId: string }).eventId);
  });
  registry.register("webhooks.rematch", async () => {
    deps.stack.processor.rematch();
  });
  registry.register(PROJECT_QUEUE, async () => {
    deps.stack.projector.run();
  });
  registry.register(RETENTION_QUEUE, async () => {
    deps.stack.retention.run();
  });
  registry.register(REPLY_SEND_QUEUE, async (job) => {
    await deps.stack.drafts.retry((job.payload as { draftId: string }).draftId);
  });
}
