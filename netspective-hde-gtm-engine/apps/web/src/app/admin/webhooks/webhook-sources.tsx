"use client";
import { PageShell } from "../../../components/shell/PageShell.js";
import { useCallback, useEffect, useState } from "react";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";
import {
  browserEngagementApi,
  type EngagementApi,
  type SnsSubscription,
  type WebhookEvent,
  type WebhookSource,
} from "../../../lib/engagement-api.js";

// Webhook sources (feature 010 US1): each source's verification mode and whether a secret reference is set
// (never the secret), recent delivery metadata (never a body), and SNS subscriptions waiting for an administrator.
// Changes appear only for holders of webhooks.manage.
const MODE_TEXT = { hmac_sha256: "Shared-secret signature", sns: "Amazon SNS signature" } as const;

export function WebhookSources({
  permissions,
  api = browserEngagementApi,
}: {
  permissions: readonly string[];
  api?: EngagementApi;
}) {
  const manage = permissions.includes("webhooks.manage");
  const [sources, setSources] = useState<WebhookSource[] | null>(null);
  const [events, setEvents] = useState<WebhookEvent[]>([]);
  const [subs, setSubs] = useState<SnsSubscription[]>([]);
  const [topics, setTopics] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    Promise.all([api.sources(), api.events({}), api.subscriptions()])
      .then(([s, e, sub]) => {
        setSources(s.items);
        setEvents(e.items);
        setSubs(sub.items);
        setError(null);
      })
      .catch((e: unknown) => setError(describeCatalogueError(e)));
  }, [api]);
  useEffect(load, [load]);
  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      load();
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  };
  return (
    <PageShell title="Webhooks" purpose="Inbound sources and their delivery state.">
      {error ? <p role="alert">{error}</p> : null}
      {sources === null && !error ? <p>Loading…</p> : null}
      <section aria-label="Sources">
        <h2>Sources</h2>
        <ul>
          {sources?.map((s) => (
            <li key={s.key}>
              <strong>{s.key}</strong> · {MODE_TEXT[s.verificationMode]} ·{" "}
              {s.enabled ? "Enabled" : "Disabled"}
              {s.verificationMode === "hmac_sha256"
                ? s.secretConfigured
                  ? " · Secret reference set"
                  : " · No secret reference"
                : ` · Topics: ${s.topicArns.join(", ") || "none"}`}
              {manage ? (
                <div>
                  <button
                    type="button"
                    onClick={() => void act(() => api.updateSource(s.key, { enabled: !s.enabled }))}
                    data-mutates="true"
                  >
                    {s.enabled ? `Disable ${s.key}` : `Enable ${s.key}`}
                  </button>
                  {s.verificationMode === "sns" ? (
                    <>
                      <label>
                        Topic ARNs for {s.key}
                        <input
                          value={topics[s.key] ?? s.topicArns.join(",")}
                          onChange={(e) => setTopics({ ...topics, [s.key]: e.target.value })}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          void act(() =>
                            api.updateSource(s.key, {
                              topicArns: (topics[s.key] ?? "")
                                .split(",")
                                .map((t) => t.trim())
                                .filter(Boolean),
                            }),
                          )
                        }
                        data-mutates="true"
                      >
                        Save topics for {s.key}
                      </button>
                    </>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Subscriptions">
        <h2>SNS subscriptions</h2>
        {subs.length === 0 ? <p>No subscriptions.</p> : null}
        <ul>
          {subs.map((s) => (
            <li key={s.id}>
              {s.source} · {s.topicArn} · {s.status}
              {manage && s.status === "pending" ? (
                <>
                  <button
                    type="button"
                    onClick={() => void act(() => api.decideSubscription(s.id, "confirm"))}
                    data-mutates="true"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => void act(() => api.decideSubscription(s.id, "refuse"))}
                  >
                    Refuse
                  </button>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Recent deliveries">
        <h2>Recent deliveries</h2>
        {events.length === 0 ? <p>No deliveries yet.</p> : null}
        <ul>
          {events.map((e) => (
            <li key={e.id}>
              {e.receivedAt.slice(0, 16).replace("T", " ")} · {e.source} · {e.verification}
              {e.failureCode ? ` (${e.failureCode})` : ""} · {e.processing}
              {e.kind ? ` · ${e.kind}` : ""}
              {e.duplicateCount > 0 ? ` · ${e.duplicateCount} duplicate(s)` : ""}
            </li>
          ))}
        </ul>
      </section>
    </PageShell>
  );
}
