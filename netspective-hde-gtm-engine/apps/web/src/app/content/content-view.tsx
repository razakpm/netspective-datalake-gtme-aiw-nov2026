"use client";
import { PageShell } from "../../components/shell/PageShell.js";
import { useEffect, useState } from "react";
import { describeCatalogueError } from "../../lib/catalogue-http.js";
import {
  browserContentApi,
  FLAG_TEXT,
  STATUS_TEXT,
  THEMES,
  type ContentApi,
  type Opportunity,
} from "../../lib/content-api.js";

// Content opportunities (feature 009 US1). An opportunity needs a validated, current hypothesis or a cluster
// of at least three approved, current signals of one type; a theme only pre-fills the form (a hypothesis).
// Flags are computed when read. Nothing here sends anything.

function CreateForm({ api, onCreated }: { api: ContentApi; onCreated: (o: Opportunity) => void }) {
  const [theme, setTheme] = useState("");
  const [point, setPoint] = useState("");
  const [offerId, setOfferId] = useState("offer-1");
  const [icpKey, setIcpKey] = useState("icp1");
  const [personaKey, setPersonaKey] = useState("integration_lead");
  const [kind, setKind] = useState<"hypothesis" | "signal">("hypothesis");
  const [refs, setRefs] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setError(null);
    try {
      const sources = refs
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((refId) => ({ kind, refId, role: "supporting" as const }));
      const o = await api.createOpportunity({
        icpKey,
        personaKey,
        offerId,
        substantivePoint: point,
        ...(theme ? { themeKey: theme } : {}),
        sources,
      });
      onCreated(o);
      setPoint("");
      setRefs("");
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  };
  return (
    <section aria-label="New opportunity">
      <h2>New opportunity</h2>
      <p>
        Start from a validated problem or a cluster of signals. A theme is only a starting point (a
        hypothesis).
      </p>
      <label>
        Theme
        <select
          value={theme}
          onChange={(e) => {
            setTheme(e.target.value);
            const t = THEMES.find((x) => x.key === e.target.value);
            if (t) setPoint(t.point);
          }}
        >
          <option value="">None</option>
          {THEMES.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label} (hypothesis)
            </option>
          ))}
        </select>
      </label>
      <label>
        Substantive point
        <textarea value={point} maxLength={500} onChange={(e) => setPoint(e.target.value)} />
      </label>
      <p>Do not enter patient or personal health information.</p>
      <label>
        ICP
        <select value={icpKey} onChange={(e) => setIcpKey(e.target.value)}>
          <option value="icp1">ICP1</option>
          <option value="icp2">ICP2</option>
        </select>
      </label>
      <label>
        Persona
        <input value={personaKey} onChange={(e) => setPersonaKey(e.target.value)} />
      </label>
      <label>
        Offer
        <select value={offerId} onChange={(e) => setOfferId(e.target.value)}>
          <option value="offer-1">Offer 1</option>
          <option value="offer-6">Offer 6</option>
        </select>
      </label>
      <label>
        Source kind
        <select value={kind} onChange={(e) => setKind(e.target.value as "hypothesis" | "signal")}>
          <option value="hypothesis">Validated hypothesis</option>
          <option value="signal">Signal cluster (at least three)</option>
        </select>
      </label>
      <label>
        Source ids
        <input value={refs} onChange={(e) => setRefs(e.target.value)} />
      </label>
      {error ? <p role="alert">{error}</p> : null}
      <button
        type="button"
        onClick={() => void submit()}
        disabled={point.trim().length < 10 || !refs.trim()}
        data-mutates="true"
      >
        Create opportunity
      </button>
    </section>
  );
}

export function ContentView({
  api = browserContentApi,
  permissions,
}: {
  api?: ContentApi;
  permissions: readonly string[];
}) {
  const [items, setItems] = useState<Opportunity[] | null>(null);
  const [status, setStatus] = useState("");
  const [offerId, setOfferId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let current = true;
    api
      .listOpportunities({ status, offerId })
      .then((r) => {
        if (current) {
          setItems(r.items);
          setError(null);
        }
      })
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api, status, offerId, reload]);
  return (
    <PageShell title="Content" purpose="Content assets and the approvals they need.">
      {permissions.includes("content.edit") ? (
        <CreateForm api={api} onCreated={() => setReload((n) => n + 1)} />
      ) : null}
      <label>
        Status
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All</option>
          {Object.entries(STATUS_TEXT).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        Offer filter
        <select value={offerId} onChange={(e) => setOfferId(e.target.value)}>
          <option value="">All</option>
          <option value="offer-1">Offer 1</option>
          <option value="offer-6">Offer 6</option>
        </select>
      </label>
      {error ? <p role="alert">{error}</p> : null}
      {items === null && !error ? <p>Loading…</p> : null}
      {items?.length === 0 ? <p>No opportunities match.</p> : null}
      <ul>
        {items?.map((o) => (
          <li key={o.id}>
            <strong>{o.substantivePoint}</strong> · {STATUS_TEXT[o.status]} ·{" "}
            {o.icpKey.toUpperCase()} · {o.offerId}
            {o.flags.map((f) => (
              <em key={f}> · {FLAG_TEXT[f] ?? f}</em>
            ))}
          </li>
        ))}
      </ul>
    </PageShell>
  );
}
