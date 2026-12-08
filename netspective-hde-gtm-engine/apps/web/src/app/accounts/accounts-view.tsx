"use client";
import { useEffect, useState } from "react";
import { DataTable, type DataColumn } from "../../components/data/data-table.js";
import { Can } from "../../components/shell/Can.js";
import { PageShell } from "../../components/shell/PageShell.js";
import { Input } from "../../components/ui/input.js";
import { Label } from "../../components/ui/label.js";
import { Button } from "../../components/ui/button.js";
import {
  browserAccountsApi,
  type AccountFilters,
  type AccountsApi,
  type AccountSummary,
} from "../../lib/accounts-api.js";
import { describeCatalogueError } from "../../lib/catalogue-http.js";

// The accounts list: the entry to the Target Account workspace (feature 013, FR-001/FR-011).
const ORG_TYPES = [
  "health_information_exchange",
  "state_medicaid_program_operator",
  "health_system",
  "medtech",
  "payer",
  "multi_site_practice",
  "biotech",
  "other",
  "unknown",
];
const FITS = ["strong", "possible", "weak", "excluded", "unknown"];
const words = (s: string) => s.replaceAll("_", " ");

const COLUMNS: DataColumn<AccountSummary>[] = [
  {
    id: "name",
    header: "Account",
    accessor: (a) => a.name,
    sortable: true,
    cell: (a) => (
      <a className="text-link underline" href={`/accounts/${a.id}/workspace`}>
        {a.name}
      </a>
    ),
  },
  { id: "orgType", header: "Type", accessor: (a) => words(a.orgType), sortable: true },
  {
    id: "fit",
    header: "ICP fit",
    accessor: (a) =>
      Object.entries(a.fit ?? {})
        .map(([k, v]) => `${k}: ${v}`)
        .join(", ") || "not assessed",
  },
  {
    id: "eligible",
    header: "Priority eligible",
    accessor: (a) => (a.priorityEligible ? "Yes" : "No"),
    sortable: true,
  },
  { id: "suppressed", header: "Suppressed", accessor: (a) => (a.suppressed ? "Yes" : "No") },
];

export function AccountsView({
  permissions,
  api = browserAccountsApi,
}: {
  permissions: readonly string[];
  api?: AccountsApi;
}) {
  const [filters, setFilters] = useState<AccountFilters>({});
  const [rows, setRows] = useState<AccountSummary[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    setRows(null);
    api
      .list(filters)
      .then((r) => current && (setRows(r.items), setNext(r.nextCursor), setError(null)))
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api, filters]);

  const set = (k: keyof AccountFilters) => (e: { target: { value: string } }) =>
    setFilters((f) => ({ ...f, [k]: e.target.value || undefined }));
  const more = async () => {
    if (!next) return;
    const r = await api.list({ ...filters, cursor: next });
    setRows((prev) => [...(prev ?? []), ...r.items]);
    setNext(r.nextCursor);
  };

  return (
    <PageShell title="Accounts" purpose="Find an account and open its workspace.">
      <div className="flex flex-wrap items-end gap-3" role="search" aria-label="Filter accounts">
        <div>
          <Label htmlFor="acc-q">Search</Label>
          <Input id="acc-q" value={filters.q ?? ""} onChange={set("q")} maxLength={100} />
        </div>
        <div>
          <Label htmlFor="acc-type">Type</Label>
          <select
            id="acc-type"
            className="block min-h-6 rounded-md border border-border-strong px-2 py-1.5 text-sm"
            value={filters.orgType ?? ""}
            onChange={set("orgType")}
          >
            <option value="">All</option>
            {ORG_TYPES.map((t) => (
              <option key={t} value={t}>
                {words(t)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="acc-fit">ICP fit</Label>
          <select
            id="acc-fit"
            className="block min-h-6 rounded-md border border-border-strong px-2 py-1.5 text-sm"
            value={filters.fit ?? ""}
            onChange={set("fit")}
          >
            <option value="">All</option>
            {FITS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="acc-elig">Priority eligible</Label>
          <select
            id="acc-elig"
            className="block min-h-6 rounded-md border border-border-strong px-2 py-1.5 text-sm"
            value={filters.eligible ?? ""}
            onChange={set("eligible")}
          >
            <option value="">Any</option>
            <option value="true">Yes</option>
            <option value="false">No</option>
          </select>
        </div>
        <Can permission="accounts.import" permissions={permissions}>
          <a className="text-link underline" href="/accounts/import">
            Import accounts
          </a>
        </Can>
      </div>
      {error ? (
        <DataTable
          caption="Accounts"
          columns={COLUMNS}
          rows={[]}
          rowKey={(a) => a.id}
          emptyWhat="accounts"
          state="error"
        />
      ) : null}
      {!error && rows === null ? <p role="status">Loading accounts</p> : null}
      {!error && rows !== null ? (
        <DataTable
          caption="Accounts"
          columns={COLUMNS}
          rows={rows}
          rowKey={(a) => a.id}
          emptyWhat="accounts"
        />
      ) : null}
      {next ? <Button onClick={() => void more()}>Load more accounts</Button> : null}
    </PageShell>
  );
}
