import { CatalogueApiError, call, newKey } from "./catalogue-http.js";

// Accounts and the account import (feature 013, task T044). Reads go through the same-origin proxy; the import
// sends the CSV as text and keeps the run report, which carries reason codes only, never row content.

export type FitStatus = "strong" | "possible" | "weak" | "excluded" | "unknown";
export interface AccountSummary {
  id: string;
  name: string;
  orgType: string;
  geography?: string;
  country?: string | null;
  fit?: Record<string, FitStatus>;
  priorityEligible: boolean;
  suppressed?: boolean;
}
export interface AccountFilters {
  orgType?: string;
  fit?: string;
  eligible?: string;
  q?: string;
  cursor?: string;
}
export interface ImportRow {
  rowNumber: number;
  outcome: string;
  reasonCodes: string[];
  entityId?: string | null;
  matchedId?: string | null;
}
export interface ImportRun {
  id: string;
  kind: "accounts" | "contacts";
  state: "queued" | "running" | "completed" | "failed" | "rejected";
  rowCount: number;
  counts: Record<string, number>;
  rows?: ImportRow[];
  fileRejectReason?: string | null;
}

export interface AccountsApi {
  list(filters: AccountFilters): Promise<{ items: AccountSummary[]; nextCursor: string | null }>;
  importCsv(csv: string, dryRun: boolean): Promise<ImportRun>;
}

const query = (f: Record<string, string | undefined>) => {
  const q = new URLSearchParams(
    Object.entries(f).filter((e): e is [string, string] => Boolean(e[1])),
  ).toString();
  return q ? `?${q}` : "";
};

async function importCsvTo(kind: "accounts" | "contacts", csv: string, dryRun: boolean) {
  const response = await fetch(`/api/v1/${kind}/import${dryRun ? "?dry_run=true" : ""}`, {
    method: "POST",
    headers: { "content-type": "text/csv", "idempotency-key": newKey() },
    body: csv,
  });
  const body = (await response.json().catch(() => ({}))) as ImportRun & { codes?: unknown };
  if (!response.ok) {
    const codes = Array.isArray(body.codes)
      ? body.codes.filter((c): c is string => typeof c === "string")
      : [];
    throw new CatalogueApiError(response.status, codes);
  }
  return body;
}

export const browserAccountsApi: AccountsApi = {
  list: (f) => call("GET", `/accounts${query({ ...f })}`),
  importCsv: (csv, dryRun) => importCsvTo("accounts", csv, dryRun),
};

/** Feature 002 T099: the contact import uses the same report shape. */
export const browserContactImportApi: Pick<AccountsApi, "importCsv"> = {
  importCsv: (csv, dryRun) => importCsvTo("contacts", csv, dryRun),
};
