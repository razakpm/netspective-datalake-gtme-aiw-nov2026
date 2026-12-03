import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildContentHarness } from "../test-support/content-harness.js";

// Feature 009 US8 (task T057; quickstart V38): sender identity, its verification, and the compliance policy.
async function problem(fn: () => unknown) {
  try {
    await fn();
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    return { status: e.status, codes: e.codes ?? [] };
  }
  throw new Error("expected a refusal");
}
const IDENTITY = {
  fromName: "Netspective",
  sendingSubdomain: "mail.netspective.example",
  replyTo: "replies@netspective.example",
  postalAddress: "1 Example Street, Example City, EX 00000",
};

describe("sender identity", () => {
  it("V38: saves a version that starts unverified, then stores the provider's answer", async () => {
    const h = buildContentHarness();
    const saved = h.settings.saveIdentity(h.lead(), IDENTITY);
    expect(saved).toMatchObject({ versionNo: 1, verified: false, checkedAt: null });
    expect((await h.settings.verify(h.lead())).verified).toBe(false);
    h.email.setDomain("mail.netspective.example", { verified: true, dkimVerified: true });
    expect(await h.settings.verify(h.lead())).toMatchObject({ verified: true, dkimVerified: true });
    const next = h.settings.saveIdentity(h.lead(), { ...IDENTITY, fromName: "Netspective Team" });
    expect(next).toMatchObject({ versionNo: 2, verified: false });
    expect(h.count("sender_identity")).toBe(2);
  });
  it("refuses a sending domain that is not a subdomain, and a reply-to on another domain", async () => {
    const h = buildContentHarness();
    expect(
      (
        await problem(() =>
          h.settings.saveIdentity(h.lead(), {
            ...IDENTITY,
            sendingSubdomain: "netspective.example",
          }),
        )
      ).codes,
    ).toEqual(["sending_domain_not_subdomain"]);
    expect(
      (
        await problem(() =>
          h.settings.saveIdentity(h.lead(), { ...IDENTITY, replyTo: "x@other.example" }),
        )
      ).codes,
    ).toEqual(["reply_to_mismatch"]);
  });
  it("needs email.settings.manage; reads need campaigns.read", async () => {
    const h = buildContentHarness();
    expect((await problem(() => h.settings.saveIdentity(h.operator(), IDENTITY))).status).toBe(403);
    expect((await problem(() => h.settings.saveIdentity(h.ai(), IDENTITY))).status).toBe(403);
    expect((await problem(() => h.settings.getIdentity(h.reader()))).status).toBe(404);
    expect(h.auditOf("sender_identity.save").map((a) => a.outcome)).toEqual(["denied", "denied"]);
  });
});

describe("compliance policy and status", () => {
  it("V38: version 1 covers US; a new version is approved by a different person", async () => {
    const h = buildContentHarness();
    expect(h.settings.listPolicies(h.reader())).toEqual([
      expect.objectContaining({
        versionNo: 1,
        coveredJurisdictions: ["US"],
        status: "approved",
        approvedBy: "system:seed",
      }),
    ]);
    const p = h.settings.proposePolicy(h.lead(), {
      coveredJurisdictions: ["US", "CA"],
      rules: { postalAddress: true, maxLinks: 5 },
      rationale: "Add Canada after a legal review (hypothesis).",
    });
    expect(p).toMatchObject({
      versionNo: 2,
      status: "proposed",
      coveredJurisdictions: ["CA", "US"],
    });
    expect((await problem(() => h.settings.approvePolicy(h.operator(), p.id))).status).toBe(403);
    expect((await problem(() => h.settings.approvePolicy(h.lead(), p.id))).status).toBe(403);
    const leadAsApprover = { ...h.admin(), userId: "lead-1" };
    expect((await problem(() => h.settings.approvePolicy(leadAsApprover, p.id))).codes).toEqual([
      "own_proposal",
    ]);
    expect(h.settings.approvePolicy(h.approver(), p.id)).toMatchObject({
      status: "approved",
      approvedBy: "marketing-1",
    });
  });
  it("reports status without any secret", async () => {
    const h = buildContentHarness();
    await h.identity();
    const s = h.settings.status(h.reader());
    expect(s).toEqual({
      sendingOn: true,
      provider: "fake",
      senderVerified: true,
      policyVersionNo: 1,
      coveredJurisdictions: ["US"],
      limits: { perSecond: 100, perHour: 1000, perDomainPerHour: 100 },
    });
    expect(JSON.stringify(s)).not.toMatch(/key|secret|password/i);
  });
});
