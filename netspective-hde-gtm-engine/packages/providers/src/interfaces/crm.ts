import type { ProviderResult } from "./result.js";

// The optional CRM provider (feature 012, research R-12, open question #15). Push only: the engine sends each
// opportunity change and takes back nothing but the CRM's own reference. No contact, note, evidence or AI field can be
// sent: the payload type below is the whole of what leaves the engine. No real adapter exists; a HubSpot or Salesforce
// adapter is chosen later by decision record.

export interface CrmOpportunityPush {
  /** The opportunity's own identifier. */
  reference: string;
  accountName: string;
  stage: string;
  occurredAt: string;
  reasonCode: string | null;
  /** A buyer-confirmed value, only when a person recorded one. */
  value: { amountMinor: number; currency: string } | null;
  /** The CRM's own reference, once it has given one. */
  crmRef?: string | null;
}

export const CRM_PUSH_FIELDS = [
  "reference",
  "accountName",
  "stage",
  "occurredAt",
  "reasonCode",
  "value",
  "crmRef",
] as const;

export interface CrmProvider {
  readonly name: string;
  /** Create or update an opportunity in the CRM. The same idempotency key returns the same result. */
  upsertOpportunity(
    push: CrmOpportunityPush,
    idempotencyKey: string,
  ): Promise<ProviderResult<{ crmRef: string }>>;
}
