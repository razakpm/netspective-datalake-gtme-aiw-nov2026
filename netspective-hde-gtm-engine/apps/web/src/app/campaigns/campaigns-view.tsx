"use client";
import { PageShell } from "../../components/shell/PageShell.js";
import { useEffect, useState } from "react";
import { describeCatalogueError } from "../../lib/catalogue-http.js";
import {
  browserCampaignsApi,
  STATE_TEXT,
  type Campaign,
  type CampaignsApi,
} from "../../lib/campaigns-api.js";

// Campaigns (feature 009 US4): the list with state and kind filters, and the build form for holders of
// campaigns.edit. A campaign sends one approved content version for one offer and ICP.
export function CampaignsView({
  api = browserCampaignsApi,
  permissions,
}: {
  api?: CampaignsApi;
  permissions: readonly string[];
}) {
  const [items, setItems] = useState<Campaign[] | null>(null);
  const [state, setState] = useState("");
  const [kind, setKind] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    assetId: "",
    contentVersionNo: "1",
    offerId: "offer-1",
    icpKey: "icp1",
  });
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let current = true;
    api
      .list({ state, kind })
      .then((r) => current && (setItems(r.items), setError(null)))
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api, state, kind, reload]);
  const create = async () => {
    setError(null);
    try {
      await api.create({ ...form, contentVersionNo: Number(form.contentVersionNo) });
      setReload((n) => n + 1);
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  };
  return (
    <PageShell title="Campaigns" purpose="Draft, approve and follow campaigns.">
      <p>
        <a href="/campaigns/approvals">Approval queue</a>
      </p>
      {permissions.includes("campaigns.edit") ? (
        <section aria-label="New campaign">
          <h2>New campaign</h2>
          <label>
            Name
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label>
            Content asset
            <input
              value={form.assetId}
              onChange={(e) => setForm({ ...form, assetId: e.target.value })}
            />
          </label>
          <label>
            Approved version
            <input
              value={form.contentVersionNo}
              onChange={(e) => setForm({ ...form, contentVersionNo: e.target.value })}
            />
          </label>
          <label>
            Offer
            <select
              value={form.offerId}
              onChange={(e) => setForm({ ...form, offerId: e.target.value })}
            >
              <option value="offer-1">Offer 1</option>
              <option value="offer-6">Offer 6</option>
            </select>
          </label>
          <label>
            ICP
            <select
              value={form.icpKey}
              onChange={(e) => setForm({ ...form, icpKey: e.target.value })}
            >
              <option value="icp1">ICP1</option>
              <option value="icp2">ICP2</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => void create()}
            disabled={form.name.trim().length < 3 || !form.assetId}
            data-mutates="true"
          >
            Create campaign
          </button>
        </section>
      ) : null}
      <label>
        State
        <select value={state} onChange={(e) => setState(e.target.value)}>
          <option value="">All</option>
          {Object.entries(STATE_TEXT).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        Kind
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">All</option>
          <option value="first_time">First time</option>
          <option value="repeat">Repeat</option>
        </select>
      </label>
      {error ? <p role="alert">{error}</p> : null}
      {items === null && !error ? <p>Loading…</p> : null}
      {items?.length === 0 ? <p>No campaigns match.</p> : null}
      <ul>
        {items?.map((c) => (
          <li key={c.id}>
            <a href={`/campaigns/${encodeURIComponent(c.id)}`}>{c.name}</a> · {STATE_TEXT[c.state]}{" "}
            · {c.kind === "first_time" ? "First time" : "Repeat"} · {c.recipients.length}{" "}
            recipient(s)
          </li>
        ))}
      </ul>
    </PageShell>
  );
}
