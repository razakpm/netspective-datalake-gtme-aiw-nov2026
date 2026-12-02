"use client";
import { useCallback, useEffect, useState } from "react";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";
import {
  browserQualificationApi,
  NOTICE_TEXT,
  OFFER_NAME,
  type Qualification,
  type QualificationApi,
} from "../../../lib/qualification-api.js";
import { AssistantPanel } from "./assistant-panel.js";
import { ConditionsPanel } from "./conditions-panel.js";
import { FactsPanel } from "./facts-panel.js";
import { OutcomePanel } from "./outcome-panel.js";
import { ScopePanel } from "./scope-panel.js";

// The qualification workspace (feature 008, spec FR-037 of the plan): the condition checklist first, then the
// ten dimensions, the assistant, the outcome and the scope request. Controls appear only for holders of each
// permission; the API enforces every permission. Nothing here sends a message to anyone.

export function QualificationWorkspace({
  id,
  permissions,
  api = browserQualificationApi,
}: {
  id: string;
  permissions: readonly string[];
  api?: QualificationApi;
}) {
  const [qualification, setQualification] = useState<Qualification | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setQualification(await api.get(id));
      setError(null);
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  }, [api, id]);
  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    return (
      <main>
        <p role="alert">{error}</p>
      </main>
    );
  }
  if (!qualification) {
    return (
      <main>
        <p>Loading…</p>
      </main>
    );
  }
  return (
    <main>
      <h1>
        {qualification.accountName ?? qualification.accountId} ·{" "}
        {OFFER_NAME[qualification.offerId] ?? qualification.offerId}
      </h1>
      {qualification.notices.map((n) => (
        <p key={n} role="note">
          {NOTICE_TEXT[n] ?? n}
        </p>
      ))}
      <ConditionsPanel qualification={qualification} />
      {qualification.earlierQualificationIds.length > 0 ? (
        <section aria-label="Earlier qualifications">
          <h2>Earlier qualifications (read only)</h2>
          <ul>
            {qualification.earlierQualificationIds.map((earlier) => (
              <li key={earlier}>
                <a href={`/qualifications/${encodeURIComponent(earlier)}`}>
                  An earlier qualification
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <FactsPanel
        qualification={qualification}
        api={api}
        permissions={permissions}
        onChanged={load}
      />
      {permissions.includes("qualification.edit") ? (
        <AssistantPanel qualificationId={qualification.id} api={api} onAccepted={load} />
      ) : null}
      <OutcomePanel
        qualification={qualification}
        api={api}
        permissions={permissions}
        onChanged={load}
      />
      <ScopePanel qualification={qualification} api={api} permissions={permissions} />
    </main>
  );
}
