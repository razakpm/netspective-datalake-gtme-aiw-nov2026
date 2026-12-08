"use client";
import { PageShell } from "../../components/shell/PageShell.js";
import { useEffect, useState } from "react";
import { describeCatalogueError } from "../../lib/catalogue-http.js";
import { browserPipelineApi, type Experiment, type PipelineApi } from "../../lib/pipeline-api.js";

// The experiments (feature 012): visible with experiments.read.
export function ExperimentList({ api = browserPipelineApi }: { api?: PipelineApi }) {
  const [items, setItems] = useState<Experiment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    api
      .listExperiments()
      .then((r) => current && setItems(r.items))
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api]);
  return (
    <PageShell title="Experiments" purpose="Validation experiments and where each stands.">
      {error ? <p role="alert">{error}</p> : null}
      {items === null && !error ? <p>Loading…</p> : null}
      <ul>
        {items?.map((e) => (
          <li key={e.id}>
            <a href={`/experiments/${e.id}`}>{e.name}</a> · {e.state.replace(/_/g, " ")}
            {e.startedOn ? ` · ${e.startedOn} to ${e.endsOn ?? "?"}` : ""}
          </li>
        ))}
      </ul>
    </PageShell>
  );
}
