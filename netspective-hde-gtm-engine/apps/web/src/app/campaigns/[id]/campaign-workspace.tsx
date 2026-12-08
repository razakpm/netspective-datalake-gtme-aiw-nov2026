"use client";
import { PageShell } from "../../../components/shell/PageShell.js";
import { useEffect, useState } from "react";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";
import {
  APPROVAL_REASON_TEXT,
  browserCampaignsApi,
  NOTICE_TEXT,
  STATE_TEXT,
  type Campaign,
  type CampaignsApi,
  type Message,
} from "../../../lib/campaigns-api.js";
import { MessagePreview } from "./message-preview.js";
import { RecipientsPanel } from "./recipients-panel.js";
import { SendPanel } from "./send-panel.js";

// One campaign (feature 009 US4 to US7): build, recipients with their reasons, the excluded list, message
// previews, the approval status and reasons, and the send panel. The API enforces every permission.
export function CampaignWorkspace({
  id,
  api = browserCampaignsApi,
  permissions,
  userId,
}: {
  id: string;
  api?: CampaignsApi;
  permissions: readonly string[];
  userId: string;
}) {
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [contacts, setContacts] = useState("");
  const refresh = async () => {
    const [c, m] = await Promise.all([api.get(id), api.messages(id)]);
    setCampaign(c);
    setMessages(m.items);
  };
  useEffect(() => {
    refresh().catch((e: unknown) => setError(describeCatalogueError(e)));
  }, [api, id]);
  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  };
  if (error && !campaign) return <p role="alert">{error}</p>;
  if (!campaign) return <p>Loading…</p>;
  const canEdit = permissions.includes("campaigns.edit") && campaign.state === "draft";
  return (
    <PageShell title={campaign.name} purpose="A campaign: its recipients, messages and approval.">
      <p>
        {STATE_TEXT[campaign.state]} ·{" "}
        {campaign.kind === "first_time" ? "First campaign for this offer and ICP" : "Repeat"} ·
        content version {campaign.contentVersionNo}
      </p>
      {campaign.notices.map((n) => (
        <p key={n} role="status">
          {NOTICE_TEXT[n] ?? n}
        </p>
      ))}
      {error ? <p role="alert">{error}</p> : null}
      <section aria-label="Approval">
        <h2>Approval</h2>
        {campaign.approvalReasons.length === 0 ? (
          <p>No approval is needed.</p>
        ) : (
          <ul>
            {campaign.approvalReasons.map((r) => (
              <li key={r}>{APPROVAL_REASON_TEXT[r] ?? r}</li>
            ))}
          </ul>
        )}
        {campaign.createdBy === userId && campaign.state === "awaiting_approval" ? (
          <p>You built this campaign, so another approver must approve it.</p>
        ) : null}
        {campaign.approval ? (
          <p>
            {campaign.approval.decision === "approve" ? "Approved" : "Rejected"} by{" "}
            {campaign.approval.approverId} on {campaign.approval.decidedAt.slice(0, 10)} (author{" "}
            {campaign.approval.authorId})
          </p>
        ) : null}
        {canEdit ? (
          <button type="button" onClick={() => void act(() => api.submit(id))} data-mutates="true">
            Submit for approval
          </button>
        ) : null}
      </section>
      {canEdit ? (
        <section aria-label="Add recipients">
          <h2>Add recipients</h2>
          <label>
            Contacts (contactId:accountId, one per line)
            <textarea value={contacts} onChange={(e) => setContacts(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={!contacts.trim()}
            onClick={() =>
              void act(() =>
                api.addRecipients(id, {
                  lockNo: campaign.lockNo,
                  contacts: contacts
                    .split(/\n+/)
                    .map((l) => l.trim().split(":"))
                    .filter((p) => p.length === 2)
                    .map(([contactId, accountId]) => ({
                      contactId: contactId!,
                      accountId: accountId!,
                    })),
                }),
              )
            }
            data-mutates="true"
          >
            Add
          </button>
          <button type="button" onClick={() => void act(() => api.evaluate(id))}>
            Re-check eligibility
          </button>
        </section>
      ) : null}
      <RecipientsPanel recipients={campaign.recipients} />
      <section aria-label="Messages">
        <h2>Messages</h2>
        {messages.length === 0 ? <p>No messages yet.</p> : null}
        {messages.map((m) => (
          <MessagePreview key={m.id} message={m} />
        ))}
      </section>
      {permissions.includes("campaigns.send") ? (
        <SendPanel api={api} campaign={campaign} onChange={() => void refresh()} />
      ) : null}
    </PageShell>
  );
}
