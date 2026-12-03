import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserCampaignsApi as camp } from "../src/lib/campaigns-api.js";
import { browserContentApi as api } from "../src/lib/content-api.js";

// Feature 009 task T072: each client method calls the right path and method, with a key on every change.
const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue(new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());
const last = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [
    string,
    RequestInit & { headers: Record<string, string> },
  ];
  return { url, method: init.method, key: init.headers["idempotency-key"] };
};
const parts = { core: [], persona: [], account: [] };

describe("the content and campaign clients", () => {
  it.each([
    [
      () => api.listOpportunities({ status: "idea" }),
      "GET",
      "/api/v1/content-opportunities?status=idea",
      false,
    ],
    [
      () =>
        api.createOpportunity({
          icpKey: "icp1",
          personaKey: "p",
          offerId: "o",
          substantivePoint: "x",
          sources: [],
        }),
      "POST",
      "/api/v1/content-opportunities",
      true,
    ],
    [() => api.getOpportunity("o 1"), "GET", "/api/v1/content-opportunities/o%201", false],
    [
      () => api.transition("o1", { to: "drafting", lockNo: 1 }),
      "POST",
      "/api/v1/content-opportunities/o1/transition",
      true,
    ],
    [
      () => api.createAsset("o1", { parts }),
      "POST",
      "/api/v1/content-opportunities/o1/assets",
      true,
    ],
    [() => api.requestDraft("o1"), "POST", "/api/v1/content-opportunities/o1/drafts", true],
    [() => api.getAsset("a1"), "GET", "/api/v1/content-assets/a1", false],
    [
      () => api.saveVersion("a1", { parts, changeReason: "x", lockNo: 1 }),
      "PUT",
      "/api/v1/content-assets/a1",
      true,
    ],
    [() => api.check({ parts }), "POST", "/api/v1/content-checks", true],
    [
      () => api.review("v1", { decision: "approved" }),
      "POST",
      "/api/v1/content-versions/v1/review",
      true,
    ],
    [() => camp.list({ state: "draft" }), "GET", "/api/v1/campaigns?state=draft", false],
    [
      () =>
        camp.create({ name: "n", icpKey: "i", offerId: "o", assetId: "a", contentVersionNo: 1 }),
      "POST",
      "/api/v1/campaigns",
      true,
    ],
    [() => camp.get("c1"), "GET", "/api/v1/campaigns/c1", false],
    [
      () => camp.addRecipients("c1", { contacts: [], lockNo: 1 }),
      "POST",
      "/api/v1/campaigns/c1/recipients",
      true,
    ],
    [
      () => camp.removeRecipient("c1", "r1"),
      "POST",
      "/api/v1/campaigns/c1/recipients/r1/remove",
      true,
    ],
    [() => camp.evaluate("c1"), "POST", "/api/v1/campaigns/c1/evaluate", true],
    [() => camp.submit("c1"), "POST", "/api/v1/campaigns/c1/submit", true],
    [
      () => camp.decide("c1", { decision: "approve" }),
      "POST",
      "/api/v1/campaigns/c1/approvals",
      true,
    ],
    [() => camp.send("c1"), "POST", "/api/v1/campaigns/c1/send", true],
    [() => camp.cancel("c1", "why"), "POST", "/api/v1/campaigns/c1/cancel", true],
    [() => camp.messages("c1"), "GET", "/api/v1/campaigns/c1/messages", false],
    [() => camp.message("m1"), "GET", "/api/v1/messages/m1", false],
    [() => camp.editPersonalisation("m1", []), "PUT", "/api/v1/messages/m1/personalisation", true],
    [() => camp.status(), "GET", "/api/v1/email/status", false],
    [() => camp.identity(), "GET", "/api/v1/email/sender-identity", false],
    [
      () =>
        camp.saveIdentity({
          fromName: "a",
          sendingSubdomain: "b",
          replyTo: "c",
          postalAddress: "d",
        }),
      "PUT",
      "/api/v1/email/sender-identity",
      true,
    ],
    [() => camp.verifyIdentity(), "POST", "/api/v1/email/sender-identity/verify", true],
    [() => camp.policies(), "GET", "/api/v1/email/compliance-policies", false],
    [
      () => camp.proposePolicy({ coveredJurisdictions: ["US"], rules: {}, rationale: "r" }),
      "POST",
      "/api/v1/email/compliance-policies",
      true,
    ],
    [() => camp.approvePolicy("p1"), "POST", "/api/v1/email/compliance-policies/p1/approve", true],
  ] as const)("%#: %s", async (fn, method, url, keyed) => {
    await fn();
    const l = last();
    expect(l.url).toBe(url);
    expect(l.method).toBe(method);
    expect(Boolean(l.key)).toBe(keyed);
  });
});
