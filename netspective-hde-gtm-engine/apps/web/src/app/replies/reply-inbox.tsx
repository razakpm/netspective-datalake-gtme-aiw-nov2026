"use client";
import { PageShell } from "../../components/shell/PageShell.js";
import { TILE_FILTERS } from "../../lib/dashboard-queries.js";
import { PresetButton } from "../../components/shell/PresetButton.js";
import { useEffect, useState } from "react";
import { describeCatalogueError } from "../../lib/catalogue-http.js";
import {
  browserRepliesApi,
  CATEGORY_TEXT,
  type Category,
  type RepliesApi,
  type ReplyFilter,
  type ReplySummary,
} from "../../lib/replies-api.js";

// The reply inbox (feature 010 US3): newest first, filtered by unread, held, unmatched or an opt-out waiting
// for a person, and by category. A held reply shows no preview: it may contain patient information.
const FILTERS: [ReplyFilter, string][] = [
  ["all", "All"],
  ["unread", "Unread"],
  ["held", "Held"],
  ["unmatched", "Unmatched"],
  ["optout_review", "Opt-out to confirm"],
  ["awaiting_approval", "Draft awaiting approval"],
];

export function ReplyInbox({ api = browserRepliesApi }: { api?: RepliesApi }) {
  const [items, setItems] = useState<ReplySummary[] | null>(null);
  const [filter, setFilter] = useState<ReplyFilter>("all");
  const [category, setCategory] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    setItems(null);
    api
      .list({ filter, category })
      .then((r) => current && (setItems(r.items), setError(null)))
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api, filter, category]);
  return (
    <PageShell title="Replies" purpose="Replies to sent messages, newest first.">
      <PresetButton onApply={() => setFilter(TILE_FILTERS.repliesFilter)} />
      <label>
        Show
        <select value={filter} onChange={(e) => setFilter(e.target.value as ReplyFilter)}>
          {FILTERS.map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        Category
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Any</option>
          {Object.entries(CATEGORY_TEXT).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {error ? <p role="alert">{error}</p> : null}
      {items === null && !error ? <p>Loading…</p> : null}
      {items?.length === 0 ? <p>No replies match.</p> : null}
      <ul aria-label="Replies">
        {items?.map((r) => (
          <li key={r.id}>
            <a href={`/replies/${encodeURIComponent(r.id)}`}>
              {r.accountName ?? "Unmatched sender"} · {r.receivedAt.slice(0, 16).replace("T", " ")}
            </a>
            {!r.read ? <strong> · Unread</strong> : null}
            {r.category ? (
              <span>
                {" "}
                · {CATEGORY_TEXT[r.category as Category]}
                {r.categorySource === "assistant" ? " (suggested)" : ""}
              </span>
            ) : null}
            {r.hold === "held_phi" ? <span> · Held: possible patient information</span> : null}
            {r.hold === "oversized" ? <span> · Too large to show</span> : null}
            {!r.matched ? <span> · Unmatched</span> : null}
            {r.unsubscribeRule === "matched" ? <span> · Unsubscribed by rule</span> : null}
            {r.optOutReview === "pending" ? <span> · Opt-out to confirm</span> : null}
            {r.hold === "none" && r.preview ? <p>{r.preview}</p> : null}
          </li>
        ))}
      </ul>
    </PageShell>
  );
}
