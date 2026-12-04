import { describe, expect, it } from "vitest";
import { listActiveAccountIds } from "../src/modules/accounts/index.js";
import { contactsOfAccount } from "../src/modules/contacts/index.js";
import {
  accountEngagementFacts,
  accountOfReply,
  recordEngagement,
} from "../src/modules/engagement/index.js";
import { hypothesisTexts } from "../src/modules/hypotheses/index.js";
import { latestFitAssessments } from "../src/modules/icp/index.js";
import { offerIdsByKey } from "../src/modules/offers/index.js";
import { accountOfScopeRequest, accountQualification } from "../src/modules/qualification/index.js";
import {
  accountOfSignal,
  accountSignalFacts,
  openContradictions,
} from "../src/modules/signals/index.js";
import { accountWorkshops } from "../src/modules/workshops/index.js";
import { buildIntentHarness } from "../test-support/intent-harness.js";

// Feature 011 task T012: the read-only exports the intent module reads (identifiers, codes and dates only).
describe("the reads intent depends on", () => {
  it("reads ICP fits, signals, contradictions, hypotheses, contacts and accounts", () => {
    const h = buildIntentHarness();
    const { o, c, h: hyp, s } = h.northvale();
    const tx = h.db.raw;
    expect(latestFitAssessments(tx, o.id).map((a) => [a.icp, a.status])).toEqual([
      ["icp1", "strong"],
      ["icp2", "weak"],
    ]);
    expect(accountSignalFacts(tx, o.id)).toEqual([
      expect.objectContaining({
        id: s,
        reviewStatus: "approved",
        freshnessState: "fresh",
        evidenceStatus: "observed",
      }),
    ]);
    expect(accountOfSignal(tx, s)).toBe(o.id);
    expect(accountOfSignal(tx, "missing")).toBeNull();
    const other = h.signal(o.id);
    h.contradict(s, other);
    expect(openContradictions(tx, o.id)).toHaveLength(1);
    expect(hypothesisTexts(tx, [hyp])).toEqual([
      expect.objectContaining({ id: hyp, category: "onboarding_friction" }),
    ]);
    expect(hypothesisTexts(tx, [])).toEqual([]);
    expect(contactsOfAccount(tx, o.id)).toEqual([
      { contactId: c.id, role: "integration_lead", authorityConfirmed: false },
    ]);
    expect(listActiveAccountIds(tx)).toEqual([o.id]);
    expect(offerIdsByKey(tx)).toMatchObject({ "pilot-input-trace-workshop": "offer-6" });
  });

  it("reads engagement and replies without any text", () => {
    const h = buildIntentHarness();
    const { o, c } = h.northvale();
    h.db.transaction((tx) =>
      recordEngagement(
        tx,
        {
          accountId: o.id,
          contactId: c.id,
          kind: "downloaded",
          sourceType: "outbox",
          sourceRef: "e1",
          occurredAt: h.now().toISOString(),
        },
        h.now,
      ),
    );
    const f = accountEngagementFacts(h.db.raw, o.id);
    expect(f.events).toEqual([
      expect.objectContaining({ kind: "downloaded", category: "first_party_digital" }),
    ]);
    expect(f).toMatchObject({ interestedReplyAt: null, pendingOptOutContactIds: [] });
    expect(accountOfReply(h.db.raw, "missing")).toBeNull();
  });

  it("reads the latest qualification and the account's workshops", async () => {
    const h = buildIntentHarness();
    const q = await h.open(1);
    const facts = accountQualification(h.db.raw, q.accountId)!;
    expect(facts).toMatchObject({
      id: q.id,
      open: true,
      latestOutcome: null,
      scopeRequested: false,
    });
    expect(facts.facts.length).toBeGreaterThan(0);
    expect(accountWorkshops(h.db.raw, q.accountId)).toEqual([
      expect.objectContaining({ id: q.workshop.id }),
    ]);
    expect(accountQualification(h.db.raw, "acc-none")).toBeNull();
    expect(accountOfScopeRequest(h.db.raw, "missing")).toBeNull();
  });
});
