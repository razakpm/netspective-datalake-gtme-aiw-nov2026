import { ok, type ProviderResult } from "../interfaces/result.js";
import {
  isAllowedCertificateUrl,
  isAllowedSubscriptionUrl,
  refusedUrl,
  type CertificateFetcher,
} from "../interfaces/certificates.js";

// In-memory certificate fetcher for tests and development (feature 010): serves PEMs a test registered and
// records every call it actually makes, so a test can prove an off-list URL caused no fetch.

export class FakeCertificates implements CertificateFetcher {
  readonly name = "fake-certificates";
  readonly calls: string[] = [];
  readonly visits: string[] = [];
  private readonly pems = new Map<string, string>();

  register(url: string, pem: string): void {
    this.pems.set(url, pem);
  }

  async fetch(url: string): Promise<ProviderResult<{ pem: string }>> {
    if (!isAllowedCertificateUrl(url)) return refusedUrl();
    this.calls.push(url);
    const pem = this.pems.get(url);
    return pem ? ok({ pem }) : { ok: false, error: { code: "not_found", retryable: false } };
  }

  async visit(url: string): Promise<ProviderResult<{ status: number }>> {
    if (!isAllowedSubscriptionUrl(url)) return refusedUrl();
    this.visits.push(url);
    return ok({ status: 200 });
  }
}
