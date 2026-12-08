"use client";
import { useState } from "react";
import { FormError, errorProps } from "../../../components/shell/FormError.js";
import { MutatingAction } from "../../../components/shell/MutatingAction.js";
import { PageShell } from "../../../components/shell/PageShell.js";
import { Button } from "../../../components/ui/button.js";
import { Label } from "../../../components/ui/label.js";
import { browserAccountsApi, type AccountsApi, type ImportRun } from "../../../lib/accounts-api.js";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";

// Account import (feature 013, FR-011): a CSV upload to POST /accounts/import. The report shows counts and, per
// row, the outcome and reason codes. Row content is never shown (the API does not return it).
export function ImportForm({
  permissions,
  api = browserAccountsApi,
}: {
  permissions: readonly string[];
  api?: AccountsApi;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [run, setRun] = useState<ImportRun | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(dryRun: boolean) {
    if (!file) return setError("Choose a CSV file first.");
    setError(undefined);
    setBusy(true);
    try {
      setRun(await api.importCsv(await file.text(), dryRun));
    } catch (e) {
      setRun(null);
      setError(describeCatalogueError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageShell
      title="Import accounts"
      purpose="Add organisations from a CSV file. Check it first with a trial run."
    >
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
      <MutatingAction permission="accounts.import" permissions={permissions}>
        <Button
          variant="primary"
          disabled={busy}
          onClick={() => void submit(false)}
          data-mutates="true"
        >
          Import accounts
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
