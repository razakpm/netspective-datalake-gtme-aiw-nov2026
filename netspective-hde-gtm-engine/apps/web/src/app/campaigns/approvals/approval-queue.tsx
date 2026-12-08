"use client";
import { PageShell } from "../../../components/shell/PageShell.js";
import { TILE_FILTERS } from "../../../lib/dashboard-queries.js";
import { useEffect, useState } from "react";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";
import {
  APPROVAL_REASON_TEXT,
  browserCampaignsApi,
  REASON_TEXT,
  type Campaign,
  type CampaignsApi,
} from "../../../lib/campaigns-api.js";

// The approval queue (feature 009 US6): campaigns awaiting approval with their reasons, the recipients
// covered and excluded, and the author. Approve and reject (a reason required) show only to holders of
// campaigns.approve and are disabled for the author.
function Item({
  api,
  c,
  canApprove,
  userId,
  onDone,
}: {
  api: CampaignsApi;
  c: Campaign;
  canApprove: boolean;
  userId: string;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const isAuthor = c.createdBy === userId;
  const decide = async (decision: "approve" | "reject") => {
    setError(null);
    try {
      await api.decide(c.id, { decision, ...(reason ? { reason } : {}) });
      onDone();
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  };
  const included = c.recipients.filter((r) => r.state === "included");
  const excluded = c.recipients.filter((r) => r.state === "excluded");
  return (
    <li>
      <h2>
        <a href={`/campaigns/${encodeURIComponent(c.id)}`}>{c.name}</a>
      </h2>
      <p>Author: {c.createdBy}</p>
      <ul aria-label={`Reasons for ${c.name}`}>
        {c.approvalReasons.map((r) => (
          <li key={r}>{APPROVAL_REASON_TEXT[r] ?? r}</li>
        ))}
      </ul>
      <p>
        {included.length} recipient(s) covered; {excluded.length} excluded
        {excluded.length
          ? ` (${excluded.map((r) => r.eligibility.reasons.map((x) => REASON_TEXT[x] ?? x).join(", ")).join("; ")})`
          : ""}
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {canApprove ? (
        <div>
          {isAuthor ? <p>You built this campaign, so another approver must decide.</p> : null}
          <label>
            Reason (needed to reject)
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={isAuthor}
            onClick={() => void decide("approve")}
            data-mutates="true"
          >
            Approve
          </button>
          <button
            type="button"
            disabled={isAuthor || reason.trim().length < 3}
            onClick={() => void decide("reject")}
            data-mutates="true"
          >
            Reject
          </button>
        </div>
      ) : null}
    </li>
  );
}

export function ApprovalQueue({
  api = browserCampaignsApi,
  permissions,
  userId,
}: {
  api?: CampaignsApi;
  permissions: readonly string[];
  userId: string;
}) {
  const [items, setItems] = useState<Campaign[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let current = true;
    api
      .list({ ...TILE_FILTERS.campaigns })
      .then((r) => current && setItems(r.items))
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api, reload]);
  return (
    <PageShell title="Approvals" purpose="Campaigns waiting for an approver.">
      {error ? <p role="alert">{error}</p> : null}
      {items === null && !error ? <p>Loading…</p> : null}
      {items?.length === 0 ? <p>Nothing is waiting for approval.</p> : null}
      <ul>
        {items?.map((c) => (
          <Item
            key={c.id}
            api={api}
            c={c}
            canApprove={permissions.includes("campaigns.approve")}
            userId={userId}
            onDone={() => setReload((n) => n + 1)}
          />
        ))}
      </ul>
    </PageShell>
  );
}
