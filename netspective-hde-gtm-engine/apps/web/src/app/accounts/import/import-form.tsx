"use client";
import { useState } from "react";
import { FormError, errorProps } from "../../../components/shell/FormError.js";
import { MutatingAction } from "../../../components/shell/MutatingAction.js";
import { PageShell } from "../../../components/shell/PageShell.js";
import { Button } from "../../../components/ui/button.js";
import { Label } from "../../../components/ui/label.js";
import {
  browserAccountsApi,
  browserContactImportApi,
  type AccountsApi,
  type ImportRun,
} from "../../../lib/accounts-api.js";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";

// Account import (feature 013, FR-011) and contact import (feature 002 T099): a CSV upload to POST
// /{accounts|contacts}/import. The report shows counts and, per row, the outcome and reason codes. Row content
// is never shown (the API does not return it).
const COPY = {
  accounts: {
    title: "Import accounts",
    purpose: "Add organisations from a CSV file. Check it first with a trial run.",
    action: "Import accounts",
    permission: "accounts.import",
  },
  contacts: {
    title: "Import contacts",
    purpose:
      "Add business contacts from a CSV file. Every row needs a source and a permitted-use basis. Check it first with a trial run.",
    action: "Import contacts",
    permission: "contacts.import",
  },
} as const;

export function ImportForm({
  permissions,
  api,
  kind = "accounts",
}: {
  permissions: readonly string[];
  api?: Pick<AccountsApi, "importCsv">;
  kind?: "accounts" | "contacts";
}) {
  const copy = COPY[kind];
  const importer = api ?? (kind === "contacts" ? browserContactImportApi : browserAccountsApi);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [run, setRun] = useState<ImportRun | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(dryRun: boolean) {
    if (!file) return setError("Choose a CSV file first.");
    setError(undefined);
    setBusy(true);
    try {
      setRun(await importer.importCsv(await file.text(), dryRun));
    } catch (e) {
      setRun(null);
      setError(describeCatalogueError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageShell title={copy.title} purpose={copy.purpose}>
      <div>
        <Label htmlFor="csv">CSV file</Label>
        <input
          id="csv"
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          {...errorProps("csv", error)}
        />
        <FormError fieldId="csv" message={error} />
      </div>
      <MutatingAction permission={copy.permission} permissions={permissions}>
        <Button
          variant="primary"
          disabled={busy}
          onClick={() => void submit(false)}
          data-mutates="true"
        >
          {copy.action}
        </Button>
      </MutatingAction>
      <Button disabled={busy} onClick={() => void submit(true)} data-mutates="true">
        Trial run (nothing saved)
      </Button>
      {run ? (
        <section aria-label="Import result">
          <h2 className="text-lg font-semibold">
            {run.state === "rejected" ? "File rejected" : "Result"}
          </h2>
          {run.fileRejectReason ? (
            <p role="alert">{run.fileRejectReason.replaceAll("_", " ")}</p>
          ) : null}
          <p>{run.rowCount} rows.</p>
          <ul>
            {Object.entries(run.counts).map(([k, v]) => (
              <li key={k}>
                {k.replaceAll("_", " ")}: {v}
              </li>
            ))}
          </ul>
          {(run.rows ?? []).some((r) => r.reasonCodes.length > 0) ? (
            <table>
              <caption className="text-left font-semibold">Rows with a problem</caption>
              <thead>
                <tr>
                  <th scope="col">Row</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Reason</th>
                </tr>
              </thead>
              <tbody>
                {(run.rows ?? [])
                  .filter((r) => r.reasonCodes.length > 0)
                  .map((r) => (
                    <tr key={r.rowNumber}>
                      <th scope="row">{r.rowNumber}</th>
                      <td>{r.outcome.replaceAll("_", " ")}</td>
                      <td>{r.reasonCodes.map((c) => c.replaceAll("_", " ")).join(", ")}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ) : null}
        </section>
      ) : null}
    </PageShell>
  );
}
