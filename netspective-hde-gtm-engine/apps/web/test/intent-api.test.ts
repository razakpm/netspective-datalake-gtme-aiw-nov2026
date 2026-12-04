import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserIntentApi as api } from "../src/lib/intent-api.js";

// Feature 011 task T046: each client method calls the right path and method, with a key on every change.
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

describe("the intent client", () => {
  it.each([
    [() => api.accountIntent("a 1"), "GET", "/api/v1/accounts/a%201/intent", false],
    [() => api.history("a1"), "GET", "/api/v1/accounts/a1/intent/history", false],
    [() => api.evaluate("a1"), "POST", "/api/v1/accounts/a1/intent/evaluations", true],
    [() => api.evaluateAll(true), "POST", "/api/v1/intent/evaluations", true],
    [
      () => api.queue({ urgency: "high", sort: "review_at" }),
      "GET",
      "/api/v1/next-best-actions?urgency=high&sort=review_at",
      false,
    ],
    [() => api.queue({}), "GET", "/api/v1/next-best-actions", false],
    [() => api.action("n1"), "GET", "/api/v1/next-best-actions/n1", false],
    [
      () => api.decide("n1", { decision: "accept" }),
      "POST",
      "/api/v1/next-best-actions/n1/decisions",
      true,
    ],
  ] as const)("%#: %s %s", async (fn, method, url, keyed) => {
    await fn();
    const l = last();
    expect(l.method).toBe(method);
    expect(l.url).toBe(url);
    expect(Boolean(l.key)).toBe(keyed);
  });
});
