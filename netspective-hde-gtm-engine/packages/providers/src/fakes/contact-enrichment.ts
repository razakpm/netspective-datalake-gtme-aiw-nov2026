import {
  precheckEnrichment,
  type ContactEnrichmentProvider,
  type EnrichedContact,
  type EnrichmentRequest,
} from "../interfaces/contact-enrichment.js";
import { fail, ok, type ProviderResult } from "../interfaces/result.js";

// In-memory contact enrichment for tests and development (task T133): synthetic records keyed by business
// email or by name at a domain, scripted failures, and no network call.

export interface FakeEnrichmentRecord extends Omit<EnrichedContact, "retrievedAt"> {
  accountDomain: string;
  businessEmail?: string;
  fullName?: string;
}

export class FakeContactEnrichment implements ContactEnrichmentProvider {
  readonly name = "fake-contact-enrichment";
  /** Requests that passed the precheck and reached the lookup. */
  readonly lookups: EnrichmentRequest[] = [];
  private failures = 0;

  constructor(
    private readonly records: FakeEnrichmentRecord[] = [],
    private readonly clock: () => Date = () => new Date(),
  ) {}

  failNext(n = 1): void {
    this.failures = n;
  }

  async lookupContact(request: EnrichmentRequest): Promise<ProviderResult<EnrichedContact>> {
    const refused = precheckEnrichment(request);
    if (refused) return fail(refused);
    this.lookups.push(request);
    if (this.failures > 0) {
      this.failures -= 1;
      return fail("unavailable", true);
    }
    const domain = request.accountDomain.trim().toLowerCase();
    const email = request.businessEmail?.trim().toLowerCase();
    const name = request.fullName?.trim().toLowerCase();
    const found = this.records.find(
      (r) =>
        r.accountDomain === domain &&
        ((email && r.businessEmail?.toLowerCase() === email) ||
          (!email && name && r.fullName?.toLowerCase() === name)),
    );
    if (!found) return fail("not_found");
    return ok({
      title: found.title,
      department: found.department,
      profileUrl: found.profileUrl,
      source: found.source,
      retrievedAt: this.clock().toISOString(),
    });
  }
}
