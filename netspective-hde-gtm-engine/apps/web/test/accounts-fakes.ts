import { vi } from "vitest";
import type { AccountsApi, AccountSummary, ImportRun } from "../src/lib/accounts-api.js";
import type { Contact, Relationship, StakeholdersApi } from "../src/lib/stakeholders-api.js";

export const account = (over: Partial<AccountSummary> = {}): AccountSummary => ({
  id: "acc-1",
  name: "Northvale HIE",
  orgType: "health_information_exchange",
  fit: { icp1: "strong" },
  priorityEligible: true,
  ...over,
});
export function fakeAccountsApi(over: Partial<AccountsApi> = {}): AccountsApi {
  return {
    list: vi.fn(async () => ({
      items: [
        account(),
        account({
          id: "acc-2",
          name: "Riverbend Health",
          orgType: "health_system",
          fit: { icp2: "possible" },
          priorityEligible: false,
        }),
      ],
      nextCursor: null,
    })),
    importCsv: vi.fn(async (): Promise<ImportRun> => ({
      id: "run-1",
      kind: "accounts",
      state: "completed",
      rowCount: 2,
      counts: { created: 1, rejected: 1 },
      rows: [{ rowNumber: 3, outcome: "rejected", reasonCodes: ["missing_name"] }],
    })),
    ...over,
  };
}
export const relationship = (over: Partial<Relationship> = {}): Relationship => ({
  id: "rel-1",
  accountId: "acc-1",
  contactId: "c-1",
  titleStated: "Director of Interoperability",
  roleInferred: "interoperability_director",
  roleConfirmed: null,
  authorityStatus: "unconfirmed",
  startedAt: "2026-01-01",
  ...over,
});
export const contact = (over: Partial<Contact> = {}): Contact => ({
  id: "c-1",
  fullName: "Alex Interop",
  suppressed: false,
  relationships: [relationship()],
  ...over,
});
export function fakeStakeholdersApi(over: Partial<StakeholdersApi> = {}): StakeholdersApi {
  return {
    list: vi.fn(async () => ({ items: [contact()] })),
    setRoles: vi.fn(async () =>
      relationship({ roleConfirmed: "interoperability_director", authorityStatus: "confirmed" }),
    ),
    recordEvidence: vi.fn(async () => ({ id: "ev-1" })),
    ...over,
  };
}
