"use client";
import { ExportCsvLink } from "../../components/data/export-csv-link.js";
import { useEffect, useState } from "react";
import { describeCatalogueError } from "../../lib/catalogue-http.js";
import {
  browserPipelineApi,
  reportCsvUrl,
  type Filters,
  type PipelineApi,
  type ReportResult,
  type SavedReport,
} from "../../lib/pipeline-api.js";
import { defaultFilters } from "./kpi-view.js";

// Saved reports (feature 012, FR-031 to FR-033): one system report per learning question, runnable with the same
// filters as the KPIs, people's own copies, and an export with the same rows and filters as the screen.
export function Reports({
  api = browserPipelineApi,
  initial = defaultFilters(),
}: {
  api?: PipelineApi;
  initial?: Filters;
}) {
  const [reports, setReports] = useState<SavedReport[] | null>(null);
  const [filters, setFilters] = useState<Filters>(initial);
  const [result, setResult] = useState<ReportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copyName, setCopyName] = useState("");
  const load = () =>
    api
      .listReports()
      .then((r) => setReports(r.items))
      .catch((e: unknown) => setError(describeCatalogueError(e)));
  useEffect(() => {
    void load();
  }, [api]);
  const run = (r: SavedReport) =>
    api
      .runReport(r.id, r.system ? filters : { ...filters, ...r.filters })
      .then((x) => (setResult(x), setError(null)))
      .catch((e: unknown) => setError(describeCatalogueError(e)));
  return (
    <section aria-label="Reports">
      <h2>Reports</h2>
      {error ? <p role="alert">{error}</p> : null}
      <label>
        Report from
        <input
          type="date"
          value={filters.from}
          onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))}
        />
      </label>
      <label>
        Report to
        <input
          type="date"
          value={filters.to}
          onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))}
        />
      </label>
      <ul>
        {reports?.map((r) => (
          <li key={r.id}>
            <strong>{r.name}</strong>
            {r.system ? "" : " (your copy)"}
            {r.question ? ` · ${r.question}` : ""}{" "}
            <button
              type="button"
              onClick={() => void run(r)}
              aria-label={`Run ${r.name}`}
              data-mutates="true"
            >
              Run
            </button>
          </li>
        ))}
      </ul>
      {result ? (
        <div aria-label="Result">
          <h3>{result.report.name}</h3>
          <p>
            {result.filters.from} to {result.filters.to} · ICP{" "}
            {result.filters.icp.replace("_", " ")} · offer {result.filters.offer.replace("_", " ")}{" "}
            · computed {result.computedAt.slice(0, 16).replace("T", " ")}
          </p>
          {result.rows.length === 0 ? (
            <p>No data for this period.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  {result.columns.map((c) => (
                    <th key={c}>{c.replace(/_/g, " ")}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row, i) => (
                  <tr key={i}>
                    {result.columns.map((c) => (
                      <td key={c}>{row[c] ?? "—"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <ExportCsvLink href={reportCsvUrl(result.report.id, result.filters)} label="report" />
          <label>
            Name for a copy
            <input value={copyName} maxLength={100} onChange={(e) => setCopyName(e.target.value)} />
          </label>
          <button
            data-mutates="true"
            type="button"
            disabled={copyName === ""}
            onClick={() =>
              void api
                .saveReportCopy({
                  reportKey: result.report.reportKey,
                  name: copyName,
                  filters: result.filters,
                })
                .then(() => (setCopyName(""), load()))
                .catch((e: unknown) => setError(describeCatalogueError(e)))
            }
          >
            Save a copy
          </button>
        </div>
      ) : null}
    </section>
  );
}
