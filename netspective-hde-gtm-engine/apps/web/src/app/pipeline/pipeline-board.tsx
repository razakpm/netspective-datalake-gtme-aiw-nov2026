"use client";
import { PageShell } from "../../components/shell/PageShell.js";
import { ExportCsvLink } from "../../components/data/export-csv-link.js";
import { useCallback, useEffect, useState } from "react";
import { describeCatalogueError } from "../../lib/catalogue-http.js";
import {
  browserPipelineApi,
  csvUrl,
  STAGES,
  STAGE_LABEL,
  type Opportunity,
  type OpportunityFilter,
  type PipelineApi,
} from "../../lib/pipeline-api.js";

// The pipeline board (feature 012, FR-001, FR-026): opportunities by stage, with filters. There is no deal value,
// forecast, weighted pipeline or probability anywhere on this screen. Nothing here sends anything.
export function PipelineBoard({
  api = browserPipelineApi,
}: {
  permissions?: readonly string[];
  api?: PipelineApi;
}) {
  const [filter, setFilter] = useState<OpportunityFilter>({});
  const [items, setItems] = useState<Opportunity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    let current = true;
    api
      .listOpportunities(filter)
      .then((r) => {
        if (!current) return;
        setItems(r.items);
        setError(null);
      })
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api, filter]);
  useEffect(() => load(), [load]);
  const set = (k: keyof OpportunityFilter) => (e: { target: { value: string } }) =>
    setFilter((f) => ({ ...f, [k]: e.target.value || undefined }));
  return (
    <PageShell title="Pipeline" purpose="Opportunities by stage.">
      <div aria-label="Filters">
        <label>
          State
          <select value={filter.state ?? ""} onChange={set("state")}>
            <option value="">All</option>
            <option value="open">Open</option>
            <option value="closed">Closed</option>
          </select>
        </label>
        <label>
          Stage
          <select value={filter.stage ?? ""} onChange={set("stage")}>
            <option value="">All</option>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABEL(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Flag
          <select value={filter.flag ?? ""} onChange={set("flag")}>
            <option value="">All</option>
            <option value="icp_excluded">ICP excluded</option>
            <option value="trigger_corrected">Trigger corrected</option>
          </select>
        </label>
        <label>
          ICP
          <select value={filter.icp ?? ""} onChange={set("icp")}>
            <option value="">All</option>
            <option value="icp_1">ICP 1</option>
            <option value="icp_2">ICP 2</option>
          </select>
        </label>
        <ExportCsvLink href={csvUrl("/opportunities", filter)} label="pipeline" />
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {items === null && !error ? <p>Loading…</p> : null}
      {items?.length === 0 ? <p>No opportunities match.</p> : null}
      {items
        ? STAGES.filter((s) => items.some((o) => o.stage === s)).map((stage) => (
            <section key={stage} aria-label={STAGE_LABEL(stage)}>
              <h2>
                {STAGE_LABEL(stage)} ({items.filter((o) => o.stage === stage).length})
              </h2>
              <ul>
                {items
                  .filter((o) => o.stage === stage)
                  .map((o) => (
                    <li key={o.id}>
                      <a href={`/pipeline/${o.id}`}>{o.accountName}</a>
                      {o.offerKey ? ` · ${o.offerKey}` : ""}
                      {o.flags.length
                        ? ` · ${o.flags.map((f) => f.replace(/_/g, " ")).join(", ")}`
                        : ""}
                    </li>
                  ))}
              </ul>
            </section>
          ))
        : null}
    </PageShell>
  );
}
