"use client";
import { useState, type FormEvent } from "react";
import { PhiWarning } from "../../components/phi-warning.js";
import { describeCatalogueError } from "../../lib/catalogue-http.js";
import {
  REJECT_REASON_LABEL,
  type Action,
  type ActionSummary,
  type IntentApi,
  type RejectReason,
} from "../../lib/intent-api.js";

// Accept, reject (with a reason) or snooze (at most 30 days) one open action (feature 011 US4). Shown only to
// holders of intent.decide; accepting an action that needs approval is shown only to holders of intent.approve.
// The API enforces both. Accepting sends nothing: it records who will take the step.
export function DecisionControls({
  action,
  permissions,
  api,
  onDecided,
}: {
  action: Pick<ActionSummary, "id" | "state" | "approval">;
  permissions: readonly string[];
  api: IntentApi;
  onDecided: (a: Action) => void;
}) {
  const [mode, setMode] = useState<"none" | "reject" | "snooze">("none");
  const [reason, setReason] = useState<RejectReason>("wrong_timing");
  const [notes, setNotes] = useState("");
  const [until, setUntil] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (action.state !== "open" || !permissions.includes("intent.decide")) return null;
  const canAccept = action.approval !== "approve" || permissions.includes("intent.approve");
  const run = (p: Promise<Action>) =>
    p
      .then((a) => {
        setError(null);
        setMode("none");
        onDecided(a);
      })
      .catch((e: unknown) => setError(describeCatalogueError(e)));
  const reject = (e: FormEvent) => {
    e.preventDefault();
    void run(
      api.decide(action.id, {
        decision: "reject",
        reasonCode: reason,
        ...(notes ? { notes } : {}),
      }),
    );
  };
  const snooze = (e: FormEvent) => {
    e.preventDefault();
    void run(api.decide(action.id, { decision: "snooze", snoozedUntil: until }));
  };
  return (
    <div aria-label="Decide">
      {canAccept ? (
        <button
          type="button"
          onClick={() => void run(api.decide(action.id, { decision: "accept" }))}
          data-mutates="true"
        >
          Accept
        </button>
      ) : (
        <p>Needs approval by a service lead.</p>
      )}
      <button type="button" onClick={() => setMode("reject")} data-mutates="true">
        Reject
      </button>
      <button type="button" onClick={() => setMode("snooze")} data-mutates="true">
        Snooze
      </button>
      {mode === "reject" ? (
        <form onSubmit={reject} aria-label="Reject">
          <label>
            Reason
            <select value={reason} onChange={(e) => setReason(e.target.value as RejectReason)}>
              {Object.entries(REJECT_REASON_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Notes (optional)
            <textarea value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <PhiWarning value={notes} />
          <button type="submit" data-mutates="true">
            Confirm rejection
          </button>
        </form>
      ) : null}
      {mode === "snooze" ? (
        <form onSubmit={snooze} aria-label="Snooze">
          <label>
            Snooze until
            <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
          </label>
          <p>At most 30 days ahead.</p>
          <button type="submit" data-mutates="true">
            Confirm snooze
          </button>
        </form>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
