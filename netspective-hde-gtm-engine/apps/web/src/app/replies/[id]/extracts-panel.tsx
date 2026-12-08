"use client";
import { useState } from "react";
import { EvidenceBadge } from "../../../components/evidence/evidence-badge.js";
import { replyExtractLabel } from "../../../lib/evidence-status.js";
import { PhiWarning } from "../../../components/phi-warning.js";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";
import { EXTRACT_TEXT, type Extract, type RepliesApi } from "../../../lib/replies-api.js";

// What the buyer said (feature 010 US6): each statement with its quote from the reply. It stays a suggestion
// until a holder of buyer_statements.confirm confirms it (optionally reworded) or rejects it; confirming records
// a buyer-confirmed signal.
export function ExtractsPanel({
  extracts,
  canDecide,
  api,
  onChange,
}: {
  extracts: Extract[];
  canDecide: boolean;
  api: RepliesApi;
  onChange: () => void;
}) {
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const decide = async (e: Extract, decision: "confirm" | "reject") => {
    setError(null);
    try {
      const text = edits[e.id]?.trim();
      const reason = reasons[e.id]?.trim();
      await api.decideExtract(e.id, {
        decision,
        ...(decision === "confirm" && text && text !== e.text ? { text } : {}),
        ...(decision === "reject" && reason ? { reason } : {}),
      });
      onChange();
    } catch (err) {
      setError(describeCatalogueError(err));
    }
  };
  return (
    <section aria-label="Buyer statements">
      <h2>What the buyer said</h2>
      {error ? <p role="alert">{error}</p> : null}
      {extracts.length === 0 ? <p>No statements suggested.</p> : null}
      <ul>
        {extracts.map((e) => (
          <li key={e.id}>
            <strong>{EXTRACT_TEXT[e.kind] ?? e.kind}:</strong> {e.confirmedText ?? e.text}{" "}
            {e.status === "rejected" ? null : (
              <EvidenceBadge display={replyExtractLabel(e.status)} />
            )}
            <blockquote>“{e.quote}”</blockquote>
            {e.status === "confirmed" ? <p>Confirmed as buyer evidence.</p> : null}
            {e.status === "rejected" ? <p>Rejected.</p> : null}
            {e.status === "suggested" && canDecide ? (
              <div>
                <label>
                  Wording
                  <input
                    value={edits[e.id] ?? e.text}
                    onChange={(ev) => setEdits({ ...edits, [e.id]: ev.target.value })}
                  />
                </label>
                <PhiWarning value={edits[e.id] ?? ""} />
                <button type="button" onClick={() => void decide(e, "confirm")} data-mutates="true">
                  Confirm
                </button>
                <label>
                  Reason to reject
                  <input
                    value={reasons[e.id] ?? ""}
                    onChange={(ev) => setReasons({ ...reasons, [e.id]: ev.target.value })}
                  />
                </label>
                <PhiWarning value={reasons[e.id] ?? ""} />
                <button type="button" onClick={() => void decide(e, "reject")} data-mutates="true">
                  Reject
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
