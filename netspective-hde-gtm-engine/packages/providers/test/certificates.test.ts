import { describe, expect, it } from "vitest";
import {
  FakeCertificates,
  HttpsCertificates,
  isAllowedCertificateUrl,
  isAllowedSubscriptionUrl,
} from "../src/index.js";

// Feature 010 task T011 (research R-03): only allow-listed SNS hosts are ever fetched.
const GOOD = "https://sns.us-east-1.amazonaws.com/SimpleNotificationService-abc.pem";
const PEM = "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n";
const BAD = [
  "http://sns.us-east-1.amazonaws.com/x.pem",
  "https://evil.example/x.pem",
  "https://sns.us-east-1.amazonaws.com.evil.example/x.pem",
  "https://sns.us-east-1.amazonaws.com/../x.pem",
  "https://sns.us-east-1.amazonaws.com/x.pem?x=1",
  "https://sns.us-east-1.amazonaws.com/x.txt",
  "https://user@sns.us-east-1.amazonaws.com/x.pem",
];

describe("the certificate URL allow-list", () => {
  it("accepts SNS certificate URLs only", () => {
    expect(isAllowedCertificateUrl(GOOD)).toBe(true);
    for (const u of BAD) expect(isAllowedCertificateUrl(u), u).toBe(false);
    expect(
      isAllowedSubscriptionUrl(
        "https://sns.us-east-1.amazonaws.com/?Action=ConfirmSubscription&TopicArn=arn:aws:sns:us-east-1:000000000000:t&Token=abc",
      ),
    ).toBe(true);
    expect(
      isAllowedSubscriptionUrl("https://evil.example/?Action=ConfirmSubscription&Token=abc"),
    ).toBe(false);
  });
});

describe("FakeCertificates", () => {
  it("serves registered PEMs and records only allowed calls", async () => {
    const f = new FakeCertificates();
    f.register(GOOD, PEM);
    expect(await f.fetch(GOOD)).toEqual({ ok: true, value: { pem: PEM } });
    for (const u of BAD) expect((await f.fetch(u)).ok).toBe(false);
    expect(f.calls).toEqual([GOOD]);
  });
});

describe("HttpsCertificates", () => {
  const recording = (respond: () => Response) => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return respond();
    }) as unknown as typeof globalThis.fetch;
    return { fetch, calls };
  };
  it("fetches, caches by URL and never follows a redirect", async () => {
    const r = recording(() => new Response(PEM, { status: 200 }));
    const c = new HttpsCertificates({ fetch: r.fetch });
    expect((await c.fetch(GOOD)).ok).toBe(true);
    expect((await c.fetch(GOOD)).ok).toBe(true);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]!.init.redirect).toBe("manual");
    const redirect = recording(
      () =>
        new Response(null, { status: 302, headers: { location: "https://evil.example/x.pem" } }),
    );
    const d = new HttpsCertificates({ fetch: redirect.fetch });
    expect(await d.fetch(GOOD)).toMatchObject({ ok: false, error: { code: "redirect_refused" } });
  });
  it("refuses an off-list URL without any call, a body that is not a certificate, and an oversized body", async () => {
    const r = recording(() => new Response("hello", { status: 200 }));
    const c = new HttpsCertificates({ fetch: r.fetch });
    for (const u of BAD)
      expect(await c.fetch(u)).toMatchObject({ ok: false, error: { code: "url_not_allowed" } });
    expect(r.calls).toHaveLength(0);
    expect(await c.fetch(GOOD)).toMatchObject({ ok: false, error: { code: "not_a_certificate" } });
    const big = recording(() => new Response("x".repeat(20_000), { status: 200 }));
    expect(await new HttpsCertificates({ fetch: big.fetch }).fetch(GOOD)).toMatchObject({
      ok: false,
      error: { code: "too_large" },
    });
  });
});
