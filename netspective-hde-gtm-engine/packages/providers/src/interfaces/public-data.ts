import type { ProviderResult } from "./result.js";

// Public data provider interface (feature 001 FR-036, task T133): business facts about an ORGANISATION from a
// public register or directory, looked up by its web domain. It returns organisation-level facts only, never
// facts about people, and every answer names its source so a stored value can be traced.

export interface OrganisationFacts {
  domain: string;
  name: string | null;
  /** A hint for classification (for example "health_information_exchange"); a person confirms it. */
  orgTypeHint: string | null;
  geography: string | null;
  staffedBeds: number | null;
  /** Where the facts came from (register or directory name and record reference). */
  source: string;
  retrievedAt: string;
}

/** Error codes: invalid_domain, not_found, unavailable (retryable). A provider never throws. */
export interface PublicDataProvider {
  readonly name: string;
  lookupOrganisation(domain: string): Promise<ProviderResult<OrganisationFacts>>;
}

const DOMAIN = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** A bare lower-case host name: no scheme, path, port, user or whitespace. */
export const isLookupDomain = (domain: string): boolean => DOMAIN.test(domain);
