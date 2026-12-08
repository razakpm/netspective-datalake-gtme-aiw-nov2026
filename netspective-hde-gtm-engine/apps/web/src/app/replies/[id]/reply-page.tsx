"use client";
import { PageShell } from "../../../components/shell/PageShell.js";
import { useCallback, useEffect, useState } from "react";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";
import {
  browserRepliesApi,
  CATEGORY_TEXT,
  type Category,
  type RepliesApi,
  type Reply,
} from "../../../lib/replies-api.js";
import { DraftPanel } from "./draft-panel.js";
import { ExtractsPanel } from "./extracts-panel.js";

// One reply (feature 010 US3, US5, US6): the new text (never for a held reply), how it was matched, the opt-out
// rule's result, the assistant's suggestion beside the category a person set, the opt-out review, the buyer
// statements and the draft. The assistant only suggests; a person decides.
const MATCH_TEXT: Record<Reply["matchMethod"], string> = {
  thread: "Matched by the email thread",
  address: "Matched by the sender's address",
  manual: "Linked by hand",
  none: "Not matched to a message",
};

export function ReplyPage({
  id,
  permissions,
  api = browserRepliesApi,
}: {
  id: string;
  permissions: readonly string[];
  api?: RepliesApi;
}) {
  const can = (p: string) => permissions.includes(p);
  const [reply, setReply] = useState<Reply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<Category>("interested");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api
      .get(id)
      .then((r) => (setReply(r), setError(null)))
      .catch((e: unknown) => setError(describeCatalogueError(e)));
  }, [api, id]);
  useEffect(load, [load]);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      load();
    } catch (e) {
      setError(describeCatalogueError(e));
    } finally {
      setBusy(false);
    }
  };
  if (!reply) return <div>{error ? <p role="alert">{error}</p> : <p>Loading…</p>}</div>;
  const suggestion = [...reply.analyses].reverse().find((a) => a.source === "assistant");
  const set = [...reply.analyses].reverse().find((a) => a.source === "operator");
  return (
    <PageShell
      title={`Reply from ${reply.accountName ?? "an unmatched sender"}`}
      purpose="Read the reply, review what the buyer said and decide the next step."
    >
      {error ? <p role="alert">{error}</p> : null}
      <p>
        {MATCH_TEXT[reply.matchMethod]}
        {reply.fromOtherAddress ? " · Sent from a different address than the recipient's" : ""}
      </p>
      {reply.unsubscribeRule === "matched" ? (
        <p>The sender asked to unsubscribe: their address was suppressed by rule.</p>
      ) : null}
      {reply.hold === "held_phi" ? (
        <p role="note">
          Held: this reply may contain patient information. Its text is not kept and it is never
          given to the assistant.
        </p>
      ) : null}
      {reply.hold === "oversized" ? (
        <p role="note">This reply was too large to keep its text.</p>
      ) : null}
      {reply.hold === "none" ? (
        <section aria-label="Reply text">
          <h2>{reply.subject}</h2>
          <pre>{reply.newText}</pre>
          {reply.attachments > 0 ? <p>{reply.attachments} attachment(s), not kept.</p> : null}
        </section>
      ) : null}
      {can("replies.triage") && !reply.read ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void act(() => api.markRead(id))}
          data-mutates="true"
        >
          Mark read
        </button>
      ) : null}

      <section aria-label="Category">
        <h2>Category</h2>
        {suggestion ? (
          <p>
            Suggested: {CATEGORY_TEXT[suggestion.category]} ({suggestion.confidence ?? "no"}{" "}
            confidence) — {suggestion.rationale}
            {suggestion.injectionSuspected
              ? " · The reply contained instructions to the assistant, ignored."
              : ""}
            {suggestion.droppedExtracts > 0
              ? ` · ${suggestion.droppedExtracts} statement(s) dropped: not quoted from the reply.`
              : ""}
          </p>
        ) : (
          <p>No suggestion yet.</p>
        )}
        {set ? <p>Set by a person: {CATEGORY_TEXT[set.category]}</p> : null}
        {can("replies.triage") ? (
          <div>
            {reply.hold === "none" ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void act(() => api.classify(id))}
              >
                Ask the assistant
              </button>
            ) : null}
            <label>
              Set category
              <select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
                {Object.entries(CATEGORY_TEXT).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() => void act(() => api.classify(id, category))}
              data-mutates="true"
            >
              Save category
            </button>
          </div>
        ) : null}
      </section>

      {reply.optOutReview === "pending" ? (
        <section aria-label="Opt-out review">
          <h2>Opt-out to confirm</h2>
          <p>The assistant read this as an unsubscribe request the rule did not catch.</p>
          {can("replies.triage") ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void act(() => api.decideOptOut(id, "confirm"))}
                data-mutates="true"
              >
                Confirm opt-out
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void act(() => api.decideOptOut(id, "dismiss"))}
                data-mutates="true"
              >
                Dismiss
              </button>
            </>
          ) : null}
        </section>
      ) : null}

      <ExtractsPanel
        extracts={reply.extracts}
        canDecide={can("buyer_statements.confirm")}
        api={api}
        onChange={load}
      />
      <DraftPanel reply={reply} permissions={permissions} api={api} onChange={load} />
    </PageShell>
  );
}
