import { call, newKey } from "./catalogue-http.js";

// The people at an account, their roles and authority, and the actions that change them (feature 013, T044),
// over the contacts contract (specs/002-accounts-contacts-icp/contracts/contacts.openapi.yaml).

export const ROLES = [
  "operational_user",
  "onboarding_data_quality_lead",
  "integration_lead",
  "data_engineering_lead",
  "interoperability_director",
  "data_operations_director",
  "data_governance_lead",
  "privacy_compliance_lead",
  "cmio",
  "cdo",
  "ai_governance_lead",
  "cio",
  "cfo",
  "executive_director",
  "state_program_director",
  "procurement_contact",
  "economic_buyer",
  "champion",
  "technical_evaluator",
  "unknown",
] as const;
export type Role = (typeof ROLES)[number];

export interface Relationship {
  id: string;
  accountId: string;
  contactId: string;
  titleStated: string;
  department?: string;
  roleInferred?: Role | null;
  roleConfirmed?: Role | null;
  authorityStatus: "unconfirmed" | "confirmed";
  evidenceIds?: string[];
  startedAt: string;
  endedAt?: string | null;
}
export interface Contact {
  id: string;
  fullName?: string | null;
  businessEmail?: string | null;
  erased?: boolean;
  suppressed: boolean;
  relationships: Relationship[];
}
export interface RolesUpdate {
  roleInferred?: Role | null;
  roleConfirmed?: Role | null;
  authorityStatus?: "unconfirmed" | "confirmed";
  evidenceIds?: string[];
}
export const EVIDENCE_TOPICS = [
  "sender_onboarding_friction",
  "ig_change_friction",
  "stalled_ai_pilot",
  "demonstrated_data_problem",
  "generic_ai_interest",
  "mid_size_judgement",
  "economic_buyer_confirmation",
  "other",
] as const;
export interface EvidenceInput {
  accountId: string;
  contactId?: string;
  topic: (typeof EVIDENCE_TOPICS)[number];
  what: string;
  whereRef: string;
  observedAt: string;
  status: "observed" | "buyer_confirmed";
}

export interface StakeholdersApi {
  list(accountId?: string): Promise<{ items: Contact[] }>;
  setRoles(relationshipId: string, body: RolesUpdate): Promise<Relationship>;
  recordEvidence(body: EvidenceInput): Promise<{ id: string }>;
  /** Feature 002 T099: suppression, relationship end and erasure on request. */
  suppress?(contactId: string, reason: string): Promise<{ id: string }>;
  endRelationship?(relationshipId: string, endedAt: string, reason: string): Promise<unknown>;
  erase?(contactId: string, reason: string): Promise<void>;
}

export const browserStakeholdersApi: StakeholdersApi = {
  list: (accountId) =>
    call("GET", `/contacts${accountId ? `?accountId=${encodeURIComponent(accountId)}` : ""}`),
  setRoles: (id, body) =>
    call("PUT", `/relationships/${encodeURIComponent(id)}/roles`, newKey(), body),
  recordEvidence: (body) => call("POST", "/evidence", newKey(), body),
  suppress: (contactId, reason) =>
    call("POST", "/suppressions", newKey(), { scope: "contact", contactId, reason }),
  endRelationship: (id, endedAt, reason) =>
    call("POST", `/relationships/${encodeURIComponent(id)}/end`, newKey(), { endedAt, reason }),
  erase: (contactId, reason) =>
    call("DELETE", `/contacts/${encodeURIComponent(contactId)}`, undefined, { reason }),
};
