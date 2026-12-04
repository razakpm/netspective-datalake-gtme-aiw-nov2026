"use client";
import { useEffect, useState } from "react";
import { describeCatalogueError } from "../../../../lib/catalogue-http.js";
import {
  browserEngagementApi,
  CATEGORY_LABEL,
  type EngagementApi,
  type EngagementEvent,
} from "../../../../lib/engagement-api.js";

// The account's engagement history (feature 010 US4): one list across sources, newest first, filterable by
// category, with each event's strength and the weights version. Opens are shown but marked unreliable.
export function EngagementPanel({
  accountId,
  api = browserEngagementApi,
}: {
  accountId: string;
  api?: EngagementApi;
}) {
  const [items, setItems] = useState<EngagementEvent[] | null>(null);
  const [version, setVersion] = useState("");
  const [category, setCategory] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    api
      .accountHistory(accountId, { category })
      .then((r) => {
        if (!current) return;
        setItems(r.items);
        setVersion(r.weightsVersion);
        setError(null);
      })
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api, accountId, category]);
  return (
    <section aria-label="Engagement">
      <h2>Engagement</h2>
      <label>
        Kind of engagement
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All</option>
          {Object.entries(CATEGORY_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {error ? <p role="alert">{error}</p> : null}
      {items === null && !error ? <p>Loading…</p> : null}
      {items?.length === 0 ? <p>No engagement recorded.</p> : null}
      <ul>
        {items?.map((e) => (
          <li key={e.id}>
            {e.occurredAt.slice(0, 10)} · {e.kind.replaceAll("_", " ")} ·{" "}
            {CATEGORY_LABEL[e.category]} · strength {e.strength}
            {e.reliable ? "" : " · unreliable (opens are not a reliable signal)"}
          </li>
        ))}
      </ul>
      {version ? <p>Weights: {version}</p> : null}
    </section>
  );
}
