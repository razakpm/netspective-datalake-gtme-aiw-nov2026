import { describe, expect, it } from "vitest";
import { buildEngagementHarness } from "../test-support/engagement-harness.js";

// Feature 010 task T018: the harness sends a campaign, enables the synthetic sources and accepts a signed delivery.
describe("engagement harness", () => {
  it("has sent messages with thread references and accepts signed HMAC and SNS deliveries", async () => {
    const x = await buildEngagementHarness();
    expect(x.h.email.sent).toHaveLength(2);
    expect(x.count("message", "thread_ref IS NOT NULL")).toBe(2);
    expect(await x.postHmac("fake-events", x.sesEvent("delivery"))).toEqual({
      status: 200,
      body: { status: "accepted" },
    });
    const env = x.snsEnvelope({ Message: x.sesEvent("delivery") });
    expect(await x.postSns("ses-events", env)).toEqual({
      status: 200,
      body: { status: "accepted" },
    });
    expect(x.count("webhook_event", "verification = 'verified'")).toBe(2);
  });
});
