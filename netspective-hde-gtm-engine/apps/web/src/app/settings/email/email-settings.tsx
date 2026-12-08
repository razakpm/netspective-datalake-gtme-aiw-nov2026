"use client";
import { PageShell } from "../../../components/shell/PageShell.js";
import { useEffect, useState } from "react";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";
import {
  browserCampaignsApi,
  type CampaignsApi,
  type EmailStatus,
  type Policy,
  type SenderIdentity,
} from "../../../lib/campaigns-api.js";

// Email settings (feature 009 US8): the sender identity and its verification, the compliance policy
// versions with propose and approve, and the status. No secret is ever shown or entered here.
export function EmailSettings({
  api = browserCampaignsApi,
  permissions,
  userId,
}: {
  api?: CampaignsApi;
  permissions: readonly string[];
  userId: string;
}) {
  const [status, setStatus] = useState<EmailStatus | null>(null);
  const [identity, setIdentity] = useState<SenderIdentity | null>(null);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    fromName: "",
    sendingSubdomain: "",
    replyTo: "",
    postalAddress: "",
  });
  const [proposal, setProposal] = useState({ jurisdictions: "US", rationale: "" });
  const refresh = async () => {
    setStatus(await api.status());
    setPolicies((await api.policies()).items);
    setIdentity(await api.identity().catch(() => null));
  };
  useEffect(() => {
    refresh().catch((e: unknown) => setError(describeCatalogueError(e)));
  }, [api]);
  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  };
  return (
    <PageShell title="Email settings" purpose="Sender identity and email compliance settings.">
      {error ? <p role="alert">{error}</p> : null}
      {status ? (
        <section aria-label="Status">
          <h2>Status</h2>
          <p>
            Sending is {status.sendingOn ? "on" : "off"} · provider {status.provider} · sender{" "}
            {status.senderVerified ? "verified" : "not verified"}
          </p>
          <p>
            Limits (hypotheses): {status.limits.perSecond} per second, {status.limits.perHour} per
            hour, {status.limits.perDomainPerHour} per recipient domain per hour
          </p>
        </section>
      ) : null}
      <section aria-label="Sender identity">
        <h2>Sender identity</h2>
        {identity ? (
          <p>
            Version {identity.versionNo}: {identity.fromName} · {identity.sendingSubdomain} ·
            reply-to {identity.replyTo} · {identity.postalAddress} ·{" "}
            {identity.verified ? "verified" : "not verified"}
          </p>
        ) : (
          <p>No sender identity yet.</p>
        )}
        {permissions.includes("email.settings.manage") ? (
          <div>
            {(["fromName", "sendingSubdomain", "replyTo", "postalAddress"] as const).map((k) => (
              <label key={k}>
                {
                  {
                    fromName: "From name",
                    sendingSubdomain: "Sending subdomain",
                    replyTo: "Reply-to mailbox",
                    postalAddress: "Postal address",
                  }[k]
                }
                <input
                  value={form[k]}
                  onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                />
              </label>
            ))}
            <button
              type="button"
              onClick={() => void act(() => api.saveIdentity(form))}
              data-mutates="true"
            >
              Save identity
            </button>
            <button
              type="button"
              disabled={!identity}
              onClick={() => void act(() => api.verifyIdentity())}
            >
              Verify domain
            </button>
          </div>
        ) : null}
      </section>
      <section aria-label="Compliance policy">
        <h2>Compliance policy</h2>
        <ul>
          {policies.map((p) => (
            <li key={p.id}>
              Version {p.versionNo} · {p.coveredJurisdictions.join(", ")} · {p.status} ·{" "}
              {p.rationale}
              {p.status === "proposed" && permissions.includes("email.settings.approve") ? (
                <button
                  type="button"
                  disabled={p.proposedBy === userId}
                  onClick={() => void act(() => api.approvePolicy(p.id))}
                  data-mutates="true"
                >
                  Approve version {p.versionNo}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        {permissions.includes("email.settings.manage") ? (
          <div>
            <label>
              Covered countries
              <input
                value={proposal.jurisdictions}
                onChange={(e) => setProposal({ ...proposal, jurisdictions: e.target.value })}
              />
            </label>
            <label>
              Rationale
              <input
                value={proposal.rationale}
                onChange={(e) => setProposal({ ...proposal, rationale: e.target.value })}
              />
            </label>
            <button
              type="button"
              disabled={proposal.rationale.trim().length < 10}
              onClick={() =>
                void act(() =>
                  api.proposePolicy({
                    coveredJurisdictions: proposal.jurisdictions
                      .split(/[\s,]+/)
                      .filter(Boolean)
                      .map((x) => x.toUpperCase()),
                    rules: {
                      postalAddress: true,
                      unsubscribeLink: true,
                      oneClickHeaders: true,
                      honestIdentity: true,
                      maxLinks: 5,
                    },
                    rationale: proposal.rationale,
                  }),
                )
              }
            >
              Propose policy
            </button>
          </div>
        ) : null}
      </section>
    </PageShell>
  );
}
