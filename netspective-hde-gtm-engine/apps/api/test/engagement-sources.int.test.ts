import { describe, expect, it } from "vitest";
import {
  latestMessageToHash,
  messageByProviderId,
  messageByThreadRef,
  recipientOfMessage,
  unsubscribeUrlsFor,
} from "../src/modules/campaigns/index.js";
import { requestFacts } from "../src/modules/engagement/index.js";
import { SignalService } from "../src/modules/signals/index.js";
import { approvedCampaign } from "../test-support/campaign-flow.js";
import { seedLinkedIntake } from "../test-support/workshop-seed.js";

// Feature 010 task T015: the read-only exports engagement uses. Each reads only and checks no permission.
describe("read-only exports for engagement", () => {
  it("finds a sent message by provider id, thread reference, recipient and email hash", async () => {
    const { h, c, ids } = await approvedCampaign();
    h.send.queue(h.lead(), c.id);
    await h.runSends();
    const sent = h.email.sent[0]!;
    const byId = h.db.transaction((tx) => messageByProviderId(tx, "fake", sent.providerMessageId));
    expect(byId).toMatchObject({
      accountId: "acc-northvale",
      threadRef: `<${sent.providerMessageId}@fake.example>`,
    });
    expect(h.db.transaction((tx) => messageByThreadRef(tx, byId!.threadRef!))?.messageId).toBe(
      byId!.messageId,
    );
    expect(h.db.transaction((tx) => recipientOfMessage(tx, byId!.messageId))?.contactId).toBe(
      byId!.contactId,
    );
    const alex = ids["alex"]!;
    expect(
      h.db.transaction((tx) => latestMessageToHash(tx, alex.emailHash, "2026-11-01T00:00:00.000Z"))
        ?.contactId,
    ).toBe(alex.id);
    expect(
      h.db.transaction((tx) => latestMessageToHash(tx, alex.emailHash, "2027-01-01T00:00:00.000Z")),
    ).toBeNull();
    expect(h.db.transaction((tx) => messageByProviderId(tx, "fake", "nope"))).toBeNull();
    const urls = unsubscribeUrlsFor(byId!.recipientId, {
      unsubscribeKey: "k".repeat(32),
      publicBaseUrl: "https://app.example.org/",
    });
    expect(urls.visible).toMatch(/^https:\/\/app\.example\.org\/public\/unsubscribe\//);
    expect(urls.oneClick).toMatch(/^https:\/\/app\.example\.org\/api\/v1\/public\/unsubscribe\//);
    expect(JSON.stringify(byId)).not.toContain("@northvale-hie.example");
  });

  it("reads a form request's account, contact and kind", async () => {
    const { h } = await approvedCampaign();
    const seeded = seedLinkedIntake(h.db, 1);
    const facts = h.db.transaction((tx) => requestFacts(tx, seeded.requestId));
    expect(facts).toMatchObject({ kind: "intake" });
    expect(facts?.accountId).toBeTruthy();
    expect(h.db.transaction((tx) => requestFacts(tx, "nope"))).toBeNull();
  });

  it("records a buyer-confirmed reply statement for a person only", async () => {
    const { h, ids } = await approvedCampaign();
    const signals = new SignalService(h.db, {
      excerptMaxChars: 500,
      similarityThreshold: 0.9,
      retentionMonths: 24,
    });
    const alex = ids["alex"]!;
    const input = {
      accountId: "acc-northvale",
      contactId: alex.id,
      observation: "Sam Pilot owns the rejection review",
      excerpt: "Our integration lead Sam Pilot owns the rejection review",
      sourceRef: "reply:r1",
      observedAt: h.now().toISOString(),
    };
    const r = h.db.transaction((tx) => signals.recordBuyerConfirmed(tx, h.operator(), input));
    expect(r.signal).toMatchObject({
      typeKey: "buyer_reply_statement",
      evidenceStatus: "buyer_confirmed",
    });
    expect(() =>
      h.db.transaction((tx) =>
        signals.recordBuyerConfirmed(tx, h.ai(), { ...input, sourceRef: "reply:r2" }),
      ),
    ).toThrow();
  });
});
