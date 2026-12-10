import type { ProviderResult } from "./result.js";

// Contact enrichment provider interface (feature 001 FR-036, task T133). It adds BUSINESS role facts (title,
// department, a public professional profile) for a person at a named organisation. The interface has no field
// for a personal address, phone number, date of birth or any health information, so none can be returned.
// A request by email must use an address on the organisation's own domain: a personal mailbox is refused
// before any lookup.

export interface EnrichmentRequest {
  accountDomain: string;
  businessEmail?: string | undefined;
  fullName?: string | undefined;
}

export interface EnrichedContact {
  title: string | null;
  department: string | null;
  /** https only. */
  profileUrl: string | null;
  /** Where the facts came from, kept with the contact as its documented origin. */
  source: string;
  retrievedAt: string;
}

/** Error codes: invalid_request, domain_mismatch, not_found, unavailable (retryable). Never throws. */
export interface ContactEnrichmentProvider {
  readonly name: string;
  lookupContact(request: EnrichmentRequest): Promise<ProviderResult<EnrichedContact>>;
}

/** The request check every implementation applies first: an identity, and an email on the account's domain. */
export function precheckEnrichment(
  request: EnrichmentRequest,
): "invalid_request" | "domain_mismatch" | null {
  const domain = request.accountDomain.trim().toLowerCase();
  const email = request.businessEmail?.trim().toLowerCase();
  const name = request.fullName?.trim();
  if (domain === "" || (!email && !name)) return "invalid_request";
  if (email) {
    const at = email.lastIndexOf("@");
    if (at < 1) return "invalid_request";
    const host = email.slice(at + 1);
    if (host !== domain && !host.endsWith(`.${domain}`)) return "domain_mismatch";
  }
  return null;
}
