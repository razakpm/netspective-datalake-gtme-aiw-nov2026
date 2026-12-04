import { fail, ok, type ProviderResult } from "../interfaces/result.js";
import {
  isAllowedCertificateUrl,
  isAllowedSubscriptionUrl,
  refusedUrl,
  type CertificateFetcher,
} from "../interfaces/certificates.js";

// HTTPS certificate fetcher for Amazon SNS (feature 010, research R-03). The allow-list is checked before any
// call; redirects are not followed; each response has a timeout and a size cap; certificates are cached by URL.

export interface HttpsCertificatesOptions {
  fetch?: typeof globalThis.fetch | undefined;
  timeoutMs?: number | undefined;
  maxBytes?: number | undefined;
}

export class HttpsCertificates implements CertificateFetcher {
  readonly name = "https-certificates";
  private readonly cache = new Map<string, string>();
  constructor(private readonly o: HttpsCertificatesOptions = {}) {}

  private async get(url: string): Promise<{ status: number; body: string } | { error: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.o.timeoutMs ?? 5000);
    try {
      const res = await (this.o.fetch ?? globalThis.fetch)(url, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
      });
      if (res.status >= 300 && res.status < 400) return { error: "redirect_refused" };
      const body = await res.text();
      if (body.length > (this.o.maxBytes ?? 16_384)) return { error: "too_large" };
      return { status: res.status, body };
    } catch (e) {
      return { error: (e as Error).name === "AbortError" ? "timeout" : "unavailable" };
    } finally {
      clearTimeout(timer);
    }
  }

  async fetch(url: string): Promise<ProviderResult<{ pem: string }>> {
    if (!isAllowedCertificateUrl(url)) return refusedUrl();
    const cached = this.cache.get(url);
    if (cached) return ok({ pem: cached });
    const r = await this.get(url);
    if ("error" in r) return fail(r.error, r.error === "timeout" || r.error === "unavailable");
    if (r.status !== 200 || !r.body.includes("BEGIN CERTIFICATE")) return fail("not_a_certificate");
    this.cache.set(url, r.body);
    return ok({ pem: r.body });
  }

  async visit(url: string): Promise<ProviderResult<{ status: number }>> {
    if (!isAllowedSubscriptionUrl(url)) return refusedUrl();
    const r = await this.get(url);
    if ("error" in r) return fail(r.error, r.error === "timeout" || r.error === "unavailable");
    return r.status === 200 ? ok({ status: 200 }) : fail("subscription_refused");
  }
}
