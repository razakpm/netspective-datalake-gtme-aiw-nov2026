import type { Tx } from "@gtm/db";

// Facts the engagement history needs from modules that import `engagement` (feature 010, research R-01).
// Importing them here would be a cycle, so the composition root fills these ports; the defaults know nothing.

export interface WorkshopFacts {
  of(tx: Tx, workshopId: string): { accountId: string; contactId: string; offerId: string } | null;
  noShowsSince(tx: Tx, since: string): { workshopId: string; at: string }[];
}
export interface QualificationFacts {
  of(tx: Tx, qualificationId: string): { accountId: string; offerId: string } | null;
}

export const NO_WORKSHOP_FACTS: WorkshopFacts = { of: () => null, noShowsSince: () => [] };
export const NO_QUALIFICATION_FACTS: QualificationFacts = { of: () => null };

export interface EngagementPorts {
  workshops: WorkshopFacts;
  qualifications: QualificationFacts;
}
