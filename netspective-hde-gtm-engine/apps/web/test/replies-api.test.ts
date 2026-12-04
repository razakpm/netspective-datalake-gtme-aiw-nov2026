import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserEngagementApi as eng } from "../src/lib/engagement-api.js";
import { browserRepliesApi as api } from "../src/lib/replies-api.js";

// Feature 010 task T051: each client method calls the right path and method, with a key on every change.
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
const st = [{ id: "s1", kind: "substantive" as const, text: "x" }];

describe("the reply and engagement clients", () => {
  it.each([
    [() => api.list({ filter: "unread" }), "GET", "/api/v1/replies?filter=unread", false],
    [() => api.get("r 1"), "GET", "/api/v1/replies/r%201", false],
    [() => api.markRead("r1"), "POST", "/api/v1/replies/r1/read", true],
    [() => api.link("r1", "m1"), "POST", "/api/v1/replies/r1/link", true],
    [() => api.classify("r1"), "POST", "/api/v1/replies/r1/analyses", true],
    [() => api.decideOptOut("r1", "confirm"), "POST", "/api/v1/replies/r1/optout-review", true],
    [
      () => api.decideExtract("e1", { decision: "reject" }),
      "POST",
      "/api/v1/reply-extracts/e1/decision",
      true,
    ],
    [() => api.createDraft("r1", st), "POST", "/api/v1/replies/r1/drafts", true],
    [() => api.getDraft("d1"), "GET", "/api/v1/reply-drafts/d1", false],
    [
      () => api.saveDraft("d1", { statements: st, lockNo: 1 }),
      "PUT",
      "/api/v1/reply-drafts/d1",
      true,
    ],
    [() => api.approveDraft("d1", 1), "POST", "/api/v1/reply-drafts/d1/approve", true],
    [() => api.sendDraft("d1"), "POST", "/api/v1/reply-drafts/d1/send", true],
    [() => api.cancelDraft("d1"), "POST", "/api/v1/reply-drafts/d1/cancel", true],
    [
      () => eng.accountHistory("a1", { category: "first_party_digital" }),
      "GET",
      "/api/v1/accounts/a1/engagement?category=first_party_digital",
      false,
    ],
    [() => eng.contactHistory("c1", {}), "GET", "/api/v1/contacts/c1/engagement", false],
    [() => eng.sources(), "GET", "/api/v1/webhook-sources", false],
    [
      () => eng.updateSource("ses-events", { enabled: true }),
      "PUT",
      "/api/v1/webhook-sources/ses-events",
      true,
    ],
    [
      () => eng.events({ source: "ses-events" }),
      "GET",
      "/api/v1/webhook-events?source=ses-events",
      false,
    ],
    [() => eng.subscriptions(), "GET", "/api/v1/sns-subscriptions", false],
    [
      () => eng.decideSubscription("s1", "confirm"),
      "POST",
      "/api/v1/sns-subscriptions/s1/decision",
      true,
    ],
  ] as const)("%#", async (fn, method, url, keyed) => {
    await fn();
    const l = last();
    expect(l.method).toBe(method);
    expect(l.url).toBe(url);
    expect(Boolean(l.key)).toBe(keyed);
  });
});
