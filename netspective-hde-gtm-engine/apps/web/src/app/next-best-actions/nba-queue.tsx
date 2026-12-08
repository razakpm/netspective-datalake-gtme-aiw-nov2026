"use client";
import { PageShell } from "../../components/shell/PageShell.js";
import { TILE_FILTERS } from "../../lib/dashboard-queries.js";
import { PresetButton } from "../../components/shell/PresetButton.js";
import { useCallback, useEffect, useState } from "react";
import { describeCatalogueError } from "../../lib/catalogue-http.js";
import {
  ACTION_LABEL,
  browserIntentApi,
  type ActionSummary,
  type IntentApi,
  type QueueFilter,
} from "../../lib/intent-api.js";
import { DecisionControls } from "./decision-controls.js";

// The next best action queue (feature 011 FR-028): current actions across accounts, filterable by action,
// urgency, owner role, confidence band and due date, sorted by the secondary score (a labelled hypothesis that
// never decides anything).
export function NbaQueue({
  permissions,
  api = browserIntentApi,
}: {
  permissions: readonly string[];
  api?: IntentApi;
}) {
  const [filter, setFilter] = useState<QueueFilter>({});
  const [items, setItems] = useState<ActionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    let current = true;
    api
      .queue(filter)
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
  const set = (k: keyof QueueFilter) => (e: { target: { value: string } }) =>
    setFilter((f) => ({ ...f, [k]: e.target.value || undefined }));
  return (
    <PageShell
      title="Next best actions"
      purpose="The next step for each account, ranked by urgency."
    >
      <PresetButton onApply={() => setFilter({ ...TILE_FILTERS.nba })} />
      <div aria-label="Filters">
        <label>
          Action
          <select value={filter.action ?? ""} onChange={set("action")}>
            <option value="">All</option>
            {Object.entries(ACTION_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Urgency
          <select value={filter.urgency ?? ""} onChange={set("urgency")}>
            <option value="">All</option>
            <option value="high">High</option>
            <option value="normal">Normal</option>
            <option value="low">Low</option>
          </select>
        </label>
        <label>
          Confidence
          <select value={filter.confidence ?? ""} onChange={set("confidence")}>
            <option value="">All</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </label>
        <label>
          Owner
          <select value={filter.ownerRole ?? ""} onChange={set("ownerRole")}>
            <option value="">All</option>
            <option value="gtm_operator">GTM operator</option>
            <option value="sales_service_lead">Service lead</option>
          </select>
        </label>
        <label>
          Due before
          <input type="date" value={filter.dueBefore ?? ""} onChange={set("dueBefore")} />
        </label>
        <label>
          Show
          <select value={filter.state ?? ""} onChange={set("state")}>
            <option value="">Open and snoozed</option>
            <option value="accepted">Accepted</option>
            <option value="rejected">Rejected</option>
            <option value="expired">Expired</option>
          </select>
        </label>
        <label>
          Sort
          <select value={filter.sort ?? ""} onChange={set("sort")}>
            <option value="">Score (a hypothesis; for sorting only)</option>
            <option value="review_at">Review date</option>
            <option value="created_at">Newest</option>
          </select>
        </label>
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {items === null && !error ? <p>Loading…</p> : null}
      {items?.length === 0 ? <p>No actions match.</p> : null}
      <ul>
        {items?.map((a) => (
          <li key={a.id}>
            <a href={`/accounts/${encodeURIComponent(a.accountId)}/workspace`}>
              {a.accountName ?? a.accountId}
            </a>
            {" · "}
            {ACTION_LABEL[a.action]} · {a.urgency} urgency · {a.confidence} confidence · review by{" "}
            {a.reviewAt.slice(0, 10)} · score {a.score}
            {a.assisted ? " · assisted" : ""}
            {a.state === "snoozed" ? " · snoozed" : ""}
            {a.noLongerAllowed
              ? ` · no longer allowed (${a.noLongerAllowed.replaceAll("_", " ")})`
              : ""}
            <DecisionControls
              action={a}
              permissions={permissions}
              api={api}
              onDecided={() => load()}
            />
          </li>
        ))}
      </ul>
    </PageShell>
  );
}
