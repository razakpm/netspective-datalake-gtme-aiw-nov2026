import { describe, expect, it } from "vitest";
import { FakeCrm, type CrmOpportunityPush } from "../src/index.js";

// Feature 012 task T048 (FR-035, FR-036, research R-12): the CRM provider contract, against the fake. Push only: one call
// per idempotency key returns the same reference, and the payload admits only a name, a reference, a stage, a time, a
// reason code and a buyer-confirmed value.
const push = (over: Partial<CrmOpportunityPush> = {}): CrmOpportunityPush => ({
  reference: "opp-1",
  accountName: "Synthetic Account",
  stage: "scoping",
  occurredAt: "2026-12-04T09:00:00.000Z",
  reasonCode: null,
  value: null,
  ...over,
});

describe("CrmProvider (fake)", () => {
  it("returns a reference, and the same one for the same idempotency key without a second call", async () => {
    const crm = new FakeCrm();
    const a = await crm.upsertOpportunity(push(), "key-1");
    const b = await crm.upsertOpportunity(push({ stage: "proposal" }), "key-1");
    expect(a).toEqual({ ok: true, value: { crmRef: expect.stringMatching(/^crm-/) } });
    expect(b).toEqual(a);
    expect(crm.calls).toHaveLength(1);
    const c = await crm.upsertOpportunity(push({ stage: "proposal" }), "key-2");
    expect(c.ok && a.ok && c.value.crmRef).toBe(a.ok ? a.value.crmRef : "");
    expect(crm.calls).toHaveLength(2);
  });
  it("gives a different opportunity a different reference, and keeps the one the CRM already gave", async () => {
    const crm = new FakeCrm();
    const a = await crm.upsertOpportunity(push({ reference: "opp-1" }), "k1");
    const b = await crm.upsertOpportunity(push({ reference: "opp-2" }), "k2");
    expect(a.ok && b.ok && a.value.crmRef !== b.value.crmRef).toBe(true);
    const again = await crm.upsertOpportunity(
      push({ reference: "opp-1", crmRef: a.ok ? a.value.crmRef : null }),
      "k3",
    );
    expect(again.ok && a.ok && again.value.crmRef === a.value.crmRef).toBe(true);
  });
  it("sends only the allowed fields and refuses any other", async () => {
    const crm = new FakeCrm();
    const r = await crm.upsertOpportunity(
      { ...push(), contactEmail: "pat@example.org" } as never,
      "k1",
    );
    expect(r).toEqual({ ok: false, error: { code: "payload_not_allowed", retryable: false } });
    expect(crm.calls).toHaveLength(0);
    const withValue = await crm.upsertOpportunity(
      push({ value: { amountMinor: 100, currency: "USD" } }),
      "k2",
    );
    expect(withValue.ok).toBe(true);
    expect(Object.keys(crm.calls[0]!.push).sort()).toEqual([
      "accountName",
      "occurredAt",
      "reasonCode",
      "reference",
      "stage",
      "value",
    ]);
  });
  it("fails as a value, not an exception, when scripted to", async () => {
    const crm = new FakeCrm();
    crm.failNext(2, true);
    expect(await crm.upsertOpportunity(push(), "k1")).toEqual({
      ok: false,
      error: { code: "crm_unavailable", retryable: true },
    });
    expect((await crm.upsertOpportunity(push(), "k1")).ok).toBe(false);
    expect((await crm.upsertOpportunity(push(), "k1")).ok).toBe(true);
    expect(crm.calls).toHaveLength(1);
    crm.failAll(false);
    expect(await crm.upsertOpportunity(push(), "k9")).toEqual({
      ok: false,
      error: { code: "crm_unavailable", retryable: false },
    });
  });
});
