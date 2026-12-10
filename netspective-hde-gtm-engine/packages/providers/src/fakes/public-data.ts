import {
  isLookupDomain,
  type OrganisationFacts,
  type PublicDataProvider,
} from "../interfaces/public-data.js";
import { fail, ok, type ProviderResult } from "../interfaces/result.js";

// In-memory public data for tests and development (task T133): answers only from the synthetic records it is
// given, can be scripted to fail, and never makes a network call.

export class FakePublicData implements PublicDataProvider {
  readonly name = "fake-public-data";
  readonly lookups: string[] = [];
  private failures = 0;
  private readonly records = new Map<string, Omit<OrganisationFacts, "retrievedAt">>();

  constructor(
    records: Omit<OrganisationFacts, "retrievedAt">[] = [],
    private readonly clock: () => Date = () => new Date(),
  ) {
    for (const r of records) this.records.set(r.domain.toLowerCase(), r);
  }

  failNext(n = 1): void {
    this.failures = n;
  }

  async lookupOrganisation(domain: string): Promise<ProviderResult<OrganisationFacts>> {
    const key = domain.trim().toLowerCase();
    if (!isLookupDomain(key)) return fail("invalid_domain");
    this.lookups.push(key);
    if (this.failures > 0) {
      this.failures -= 1;
      return fail("unavailable", true);
    }
    const record = this.records.get(key);
    if (!record) return fail("not_found");
    return ok({ ...record, retrievedAt: this.clock().toISOString() });
  }
}
