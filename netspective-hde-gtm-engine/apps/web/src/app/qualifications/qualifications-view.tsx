"use client";
import { PageShell } from "../../components/shell/PageShell.js";
import { useEffect, useState } from "react";
import { describeCatalogueError } from "../../lib/catalogue-http.js";
import {
  browserQualificationApi,
  OFFER_NAME,
  OUTCOME_TEXT,
  type DueItem,
  type QualificationApi,
  type QualificationSummary,
} from "../../lib/qualification-api.js";

// The qualification list and the Offer 6 scoping-call list (feature 008, spec FR-027). The five-business-day
// target is a hypothesis. The list is a reminder on screen: nothing here sends a message.

function DuePanel({ api }: { api: QualificationApi }) {
  const [items, setItems] = useState<DueItem[] | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [window, setWindow] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    api
      .due()
      .then((r) => {
        if (!current) return;
        setItems(r.items);
        setTarget(r.targetBusinessDays);
        setWindow(r.approachingDays ?? null);
      })
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api]);
  return (
    <section aria-label="Scoping calls due">
      <h2>Scoping calls due</h2>
      <p>
        Target: a scoping call within {target ?? "five"} business days of the workshop (a
        hypothesis, not a measured figure)
        {window === null
          ? ""
          : `; an item shows as approaching within ${window} business day(s) of its due date (also a hypothesis)`}
        . Nothing is sent from here.
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {items?.length === 0 ? <p>No Offer 6 scoping calls are waiting.</p> : null}
      <ul>
        {items?.map((i) => (
          <li key={i.workshopId}>
            <a
              href={
                i.qualificationId
                  ? `/qualifications/${encodeURIComponent(i.qualificationId)}`
                  : `/workshops/${encodeURIComponent(i.workshopId)}`
              }
            >
              {i.accountName ?? i.accountId}
            </a>{" "}
            · due {i.dueOn}
            {i.overdueBusinessDays > 0 ? (
              <strong> · {i.overdueBusinessDays} business day(s) overdue</strong>
            ) : null}
            {i.approaching ? <em> · approaching</em> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function QualificationsView({ api = browserQualificationApi }: { api?: QualificationApi }) {
  const [items, setItems] = useState<QualificationSummary[] | null>(null);
  const [offerId, setOfferId] = useState("");
  const [sqlMet, setSqlMet] = useState("");
  const [outcome, setOutcome] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    api
      .list({ offerId, sqlMet, outcome })
      .then((r) => {
        if (!current) return;
        setItems(r.items);
        setError(null);
      })
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api, offerId, sqlMet, outcome]);

  return (
    <PageShell
      title="Qualification"
      purpose="Qualification records and the Offer 6 scoping calls that are due."
    >
      <DuePanel api={api} />
      {error ? <p role="alert">{error}</p> : null}
      <label>
        Offer
        <select value={offerId} onChange={(e) => setOfferId(e.target.value)}>
          <option value="">All</option>
          <option value="offer-1">Offer 1</option>
          <option value="offer-6">Offer 6</option>
        </select>
      </label>
      <label>
        Sales-qualified
        <select value={sqlMet} onChange={(e) => setSqlMet(e.target.value)}>
          <option value="">All</option>
          <option value="true">Sales-qualified</option>
          <option value="false">Not sales-qualified</option>
        </select>
      </label>
      <label>
        Outcome
        <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
          <option value="">All</option>
          <option value="none">None recorded</option>
          {Object.entries(OUTCOME_TEXT).map(([key, text]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </select>
      </label>
      {items === null && !error ? <p>Loading…</p> : null}
      {items?.length === 0 ? <p>No qualifications match.</p> : null}
      <ul>
        {items?.map((q) => (
          <li key={q.id}>
            <a href={`/qualifications/${encodeURIComponent(q.id)}`}>
              {q.accountName ?? q.accountId} · {OFFER_NAME[q.offerId] ?? q.offerId}
            </a>{" "}
            <span>
              {q.never
                ? "Never sales-qualified"
                : q.sqlMet
                  ? "Sales-qualified"
                  : "Not sales-qualified"}
            </span>
            {q.outcome ? <span> · {OUTCOME_TEXT[q.outcome]}</span> : null}
          </li>
        ))}
      </ul>
    </PageShell>
  );
}
