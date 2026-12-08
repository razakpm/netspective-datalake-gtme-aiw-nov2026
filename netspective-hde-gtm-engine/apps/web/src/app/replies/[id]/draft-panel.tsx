"use client";
import { useEffect, useState } from "react";
import { PhiWarning } from "../../../components/phi-warning.js";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";
import { DRAFTABLE, type Draft, type RepliesApi, type Reply } from "../../../lib/replies-api.js";

// The answer to a reply (feature 010 US5). Offered only for a matched, readable reply that is interested, a
// question, not now or the wrong person. Each version shows the content-check findings; a holder of
// replies.approve approves the exact version and sends it once. Nothing leaves without that approval.
export function DraftPanel({
  reply,
  permissions,
  api,
  onChange,
}: {
  reply: Reply;
  permissions: readonly string[];
  api: RepliesApi;
  onChange: () => void;
}) {
  const can = (p: string) => permissions.includes(p);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!reply.draftId) return setDraft(null);
    api
      .getDraft(reply.draftId)
      .then(setDraft)
      .catch((e: unknown) => setError(describeCatalogueError(e)));
  }, [api, reply.draftId]);
  const current =
    [...(reply.analyses ?? [])].reverse().find((a) => a.source === "operator") ??
    [...reply.analyses].reverse().find((a) => a.source === "assistant");
  const allowed =
    reply.hold === "none" && reply.matched && current && DRAFTABLE.includes(current.category);
  const act = async (fn: () => Promise<Draft>) => {
    setBusy(true);
    setError(null);
    try {
      setDraft(await fn());
      onChange();
    } catch (e) {
      setError(describeCatalogueError(e));
    } finally {
      setBusy(false);
    }
  };
  const statements = () =>
    text
      .split(/\n\s*\n/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t, i) => ({ id: `s${i + 1}`, kind: "substantive" as const, text: t }));
  const version = draft?.versions.find((v) => v.versionNo === draft.currentVersionNo);
  return (
    <section aria-label="Reply draft">
      <h2>Answer</h2>
      {error ? <p role="alert">{error}</p> : null}
      {!allowed && !draft ? (
        <p>
          A draft is offered only for a matched, readable reply that is interested, a question, not
          now or the wrong person.
        </p>
      ) : null}
      {draft && version ? (
        <div>
          <p>
            State: {draft.state} · version {draft.currentVersionNo}
            {draft.covered ? " · approved as it stands" : ""}
          </p>
          <ol>
            {version.statements.map((s) => (
              <li key={s.id}>{s.text}</li>
            ))}
          </ol>
          {version.findings.length > 0 ? (
            <ul aria-label="Findings">
              {version.findings.map((f, i) => (
                <li key={i}>
                  {f.severity === "blocking" ? "Must fix: " : "Advice: "}
                  {f.message ?? f.code}
                </li>
              ))}
            </ul>
          ) : null}
          {draft.sends.map((s) => (
            <p key={s.attemptNo}>
              Attempt {s.attemptNo}: {s.outcome}
              {s.errorCode ? ` (${s.errorCode})` : ""}
            </p>
          ))}
          {can("replies.approve") && draft.state === "draft" ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void act(() => api.approveDraft(draft.id, draft.currentVersionNo))}
              data-mutates="true"
            >
              Approve this version
            </button>
          ) : null}
          {can("replies.approve") && (draft.state === "approved" || draft.state === "draft") ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void act(() => api.sendDraft(draft.id))}
              data-mutates="true"
            >
              Send
            </button>
          ) : null}
          {can("replies.triage") && ["draft", "blocked", "approved"].includes(draft.state) ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void act(() => api.cancelDraft(draft.id))}
            >
              Cancel draft
            </button>
          ) : null}
        </div>
      ) : null}
      {allowed && !draft && can("replies.triage") ? (
        <div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void act(() => api.createDraft(reply.id))}
            data-mutates="true"
          >
            Ask the assistant for a draft
          </button>
          <label>
            Write the answer (a blank line between statements)
            <textarea value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <PhiWarning value={text} />
          <button
            type="button"
            disabled={busy || statements().length === 0}
            onClick={() => void act(() => api.createDraft(reply.id, statements()))}
            data-mutates="true"
          >
            Save draft
          </button>
        </div>
      ) : null}
    </section>
  );
}
