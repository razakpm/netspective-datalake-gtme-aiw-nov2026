import type { SendService } from "../modules/campaigns/index.js";
import { RELEASE_QUEUE, SEND_QUEUE } from "../modules/campaigns/index.js";
import type { HandlerRegistry } from "./registry.js";

// Worker handlers for feature 009: `email.send` sends one message (safe to run more than once: the send
// gate and the compare-and-set make a second run do nothing) and `email.release` enqueues the queued
// messages the rate limits allow now.
export function registerCampaignHandlers(
  registry: HandlerRegistry,
  deps: { send: SendService },
): void {
  registry.register(SEND_QUEUE, async (job) => {
    const { messageId } = job.payload as { messageId: string };
    await deps.send.send(messageId);
  });
  registry.register(RELEASE_QUEUE, async () => {
    deps.send.release();
  });
}
