"use client";
import { PageShell } from "../../components/shell/PageShell.js";
import { ExportCsvLink } from "../../components/data/export-csv-link.js";
import { HypothesisLabel } from "../../components/evidence/hypothesis-label.js";
import { useCallback, useEffect, useState } from "react";
import { describeCatalogueError } from "../../lib/catalogue-http.js";
import {
  browserPipelineApi,
  csvUrl,
  type Figure,
  type Filters,
  type FunnelReport,
  type KpiReport,
  type PipelineApi,
} from "../../lib/pipeline-api.js";

// GTM analytics (feature 012, FR-023 to FR-030): the funnels and KPI groups for a period, ICP and offer, with the
// source target beside the actual (labelled hypothesis, measured or replaced; "to be provided" when there is none),
// and "no data" and "not applicable" states. The filters and the time the figures were computed are always shown.
// Every figure is computed from the underlying records by fixed rules, never by a language model.
const GROUP_LABEL: Record<string, string> = {
  icp_acquisition: "ICP and acquisition",
  offer1: "Offer 1",
  offer6: "Offer 6",
  offer5: "Offer 5",
  pipeline: "Pipeline",
  operations: "Operations",
};
const FUNNEL_LABEL: Record<string, string> = {
  offer1: "Offer 1",
  offer6: "Offer 6",
  offer5: "Offer 5",
};

export const defaultFilters = (today = new Date()): Filters => {
  const to = today.toISOString().slice(0, 10);
  const from = new Date(today.getTime() - 90 * 86_400_000).toISOString().slice(0, 10);
  return { from, to, icp: "all", offer: "all" };
};

function show(f: Figure): string {
  if (f.display === "no_data") return "no data";
  if (f.display === "not_applicable") return "not applicable";
  const v = f.value as number;
  return f.unit === "percent"
    ? `${v}%`
    : f.unit === "hours"
      ? `${v} h`
      : f.unit === "days"
        ? `${v} days`
        : String(v);
}
function TargetNote({ f }: { f: Figure }) {
  if (f.target === undefined) return null;
  return f.target === null ? (
    <span>
      {" "}
      · target: <HypothesisLabel status="hypothesis" provided={false} />
    </span>
  ) : (
    <span>
      {" "}
      · target {f.target.value}
      {f.unit === "percent" ? "%" : ""}{" "}
      <HypothesisLabel
        status={f.target.status}
        source={f.target.source}
        reviewedAt={f.target.reviewedAt.slice(0, 10)}
      />
    </span>
  );
}
function FigureLine({ f }: { f: Figure }) {
  return (
    <li>
      <span title={f.definition}>{f.label}</span>: {show(f)}
      <TargetNote f={f} />
      {f.conversion ? (
        <div>
          {f.conversion.label}: {show(f.conversion)}
          <TargetNote f={f.conversion} />
        </div>
      ) : null}
    </li>
  );
}

export function KpiView({
  permissions,
  api = browserPipelineApi,
  initial = defaultFilters(),
}: {
  permissions: readonly string[];
  api?: PipelineApi;
  initial?: Filters;
}) {
  const [filters, setFilters] = useState<Filters>(initial);
  const [funnels, setFunnels] = useState<FunnelReport | null>(null);
  const [kpis, setKpis] = useState<KpiReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kpiKey, setKpiKey] = useState("offer1.booked_to_held");
  const [value, setValue] = useState("");
  const [status, setStatus] = useState("measured");
  const [source, setSource] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const load = useCallback(() => {
    let current = true;
    Promise.all([api.getOfferFunnels(filters), api.getKpis(filters)])
      .then(([f, k]) => {
        if (!current) return;
        setFunnels(f);
        setKpis(k);
        setError(null);
      })
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api, filters]);
  useEffect(() => load(), [load]);
  const set =
    <K extends keyof Filters>(k: K) =>
    (e: { target: { value: string } }) =>
      setFilters((f) => ({ ...f, [k]: e.target.value as Filters[K] }));
  const shown = funnels?.filters ?? filters;
  return (
    <PageShell title="Analytics" purpose="Funnels and key figures, with their targets labelled.">
      <div aria-label="Filters">
        <label>
          From
          <input type="date" value={filters.from} onChange={set("from")} />
        </label>
        <label>
          To
          <input type="date" value={filters.to} onChange={set("to")} />
        </label>
        <label>
          ICP
          <select value={filters.icp} onChange={set("icp")}>
            <option value="all">All</option>
            <option value="icp_1">ICP 1</option>
            <option value="icp_2">ICP 2</option>
          </select>
        </label>
        <label>
          Offer
          <select value={filters.offer} onChange={set("offer")}>
            <option value="all">All</option>
            <option value="offer_1">Offer 1</option>
            <option value="offer_5">Offer 5</option>
            <option value="offer_6">Offer 6</option>
          </select>
        </label>
        <ExportCsvLink href={csvUrl("/analytics/kpis", filters)} label="KPIs" />
        <ExportCsvLink href={csvUrl("/analytics/offers", filters)} label="funnels" />
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {funnels ? (
        <p>
          Showing {shown.from} to {shown.to} · ICP {shown.icp.replace("_", " ")} · offer{" "}
          {shown.offer.replace("_", " ")} · computed{" "}
          {funnels.computedAt.slice(0, 16).replace("T", " ")}{" "}
          <button
            type="button"
            onClick={() =>
              void api
                .refreshAnalytics()
                .then(() => load())
                .catch((e: unknown) => setError(describeCatalogueError(e)))
            }
          >
            Refresh
          </button>
        </p>
      ) : null}
      {funnels
        ? Object.entries(funnels.funnels).map(([key, steps]) => (
            <section key={key} aria-label={`${FUNNEL_LABEL[key] ?? key} funnel`}>
              <h2>{FUNNEL_LABEL[key] ?? key} funnel</h2>
              <ul>
                {steps.map((s) => (
                  <FigureLine key={s.key} f={s} />
                ))}
              </ul>
            </section>
          ))
        : null}
      {kpis
        ? Object.entries(kpis.groups)
            .filter(([g]) => !["offer1", "offer6", "offer5"].includes(g))
            .map(([group, figures]) => (
              <section key={group} aria-label={GROUP_LABEL[group] ?? group}>
                <h2>{GROUP_LABEL[group] ?? group}</h2>
                <ul>
                  {figures.map((f) => (
                    <FigureLine key={f.key} f={f} />
                  ))}
                </ul>
              </section>
            ))
        : null}
      {permissions.includes("analytics.targets.manage") ? (
        <section aria-label="Update a target">
          <h2>Update a target</h2>
          <label>
            KPI
            <input value={kpiKey} onChange={(e) => setKpiKey(e.target.value)} />
          </label>
          <label>
            Value
            <input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
          </label>
          <label>
            Status
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="hypothesis">Hypothesis</option>
              <option value="measured">Measured</option>
              <option value="replaced">Replaced</option>
            </select>
          </label>
          <label>
            Source
            <input value={source} maxLength={100} onChange={(e) => setSource(e.target.value)} />
          </label>
          <button
            data-mutates="true"
            type="button"
            disabled={value === "" || Number.isNaN(Number(value)) || source === ""}
            onClick={() =>
              void api
                .updateTarget(kpiKey, { value: Number(value), status, source })
                .then((t) => {
                  setSaved(`Target saved as version ${t.versionNo}. The earlier value is kept.`);
                  load();
                })
                .catch((e: unknown) => setError(describeCatalogueError(e)))
            }
          >
            Save target
          </button>
          {saved ? <p role="status">{saved}</p> : null}
        </section>
      ) : null}
    </PageShell>
  );
}
