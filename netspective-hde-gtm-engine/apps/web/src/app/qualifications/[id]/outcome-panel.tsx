"use client";
import { useState } from "react";
import { PhiWarning } from "../../../components/phi-warning.js";
import {
  OUTCOME_TEXT,
  REASON_TEXT,
  type OutcomeKind,
  type Qualification,
  type QualificationApi,
} from "../../../lib/qualification-api.js";
import { useWork } from "../../workshops/[id]/use-work.js";

// The outcome and, for Offer 6, the scoping call (feature 008, spec FR-025 to FR-027). Qualified is possible
// only while the rules say sales-qualified. Not qualified and defer are first-class outcomes with a reason.
// A revisit date sends no message.

export function OutcomePanel({
  qualification,
  api,
  permissions,
  onChanged,
}: {
  qualification: Qualification;
  api: QualificationApi;
  permissions: readonly string[];
  onChanged: () => Promise<void>;
}) {
  const canConfirm = permissions.includes("qualification.confirm");
  const canEdit = permissions.includes("qualification.edit");
  const [outcome, setOutcome] = useState<OutcomeKind>("not_qualified");
  const [reason, setReason] = useState("no_clear_owner");
  const [notes, setNotes] = useState("");
  const [revisit, setRevisit] = useState("");
  const [why, setWhy] = useState("");
  const [calledOn, setCalledOn] = useState("");
  const [attendees, setAttendees] = useState("");
  const [callNote, setCallNote] = useState("");
  const { error, busy, run } = useWork();
  const blocked = outcome === "qualified" && !qualification.evaluation.sqlMet;
  const later = qualification.outcomes.length > 0;
  return (
    <section aria-label="Outcome and scoping call">
      <h2>Outcome</h2>
      <ol>
        {qualification.outcomes.map((o) => (
          <li key={o.id}>
            {OUTCOME_TEXT[o.outcome]}
            {o.reasonKey ? ` · ${REASON_TEXT[o.reasonKey] ?? o.reasonKey}` : ""}
            {o.revisitOn ? ` · revisit ${o.revisitOn} (no message is sent)` : ""}
            {o.changeReason ? ` · why it changed: ${o.changeReason}` : ""} · {o.recordedAt}
          </li>
        ))}
      </ol>
      {qualification.outcomes.length === 0 ? <p>No outcome has been recorded.</p> : null}
      {canConfirm ? (
        <>
          <label>
            Outcome
            <select value={outcome} onChange={(e) => setOutcome(e.target.value as OutcomeKind)}>
              {Object.entries(OUTCOME_TEXT).map(([k, t]) => (
                <option key={k} value={k}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          {blocked ? (
            <p role="note">
              Qualified is possible only when the rules say sales-qualified. See the unmet
              conditions above.
            </p>
          ) : null}
          {outcome !== "qualified" ? (
            <>
              <label>
                Reason
                <select value={reason} onChange={(e) => setReason(e.target.value)}>
                  {Object.entries(REASON_TEXT).map(([k, t]) => (
                    <option key={k} value={k}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Notes {reason === "other" ? "(required)" : "(optional)"}
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
              </label>
              <PhiWarning value={notes} />
            </>
          ) : null}
          {outcome === "defer" ? (
            <label>
              Revisit on (shown only; nothing is sent on that date)
              <input type="date" value={revisit} onChange={(e) => setRevisit(e.target.value)} />
            </label>
          ) : null}
          {later ? (
            <label>
              Why this is changing
              <input value={why} onChange={(e) => setWhy(e.target.value)} />
            </label>
          ) : null}
          {error ? <p role="alert">{error}</p> : null}
          <button
            type="button"
            disabled={busy || blocked}
            onClick={() =>
              run(async () => {
                await api.recordOutcome(qualification.id, {
                  outcome,
                  ...(outcome !== "qualified" ? { reasonKey: reason } : {}),
                  ...(notes ? { notes } : {}),
                  ...(outcome === "defer" && revisit ? { revisitOn: revisit } : {}),
                  ...(later ? { changeReason: why } : {}),
                });
                await onChanged();
              })
            }
            data-mutates="true"
          >
            Record outcome
          </button>
        </>
      ) : null}
      {qualification.offerId === "offer-6" && canEdit ? (
        <details>
          <summary>Record a scoping call</summary>
          <label>
            Date of the call
            <input type="date" value={calledOn} onChange={(e) => setCalledOn(e.target.value)} />
          </label>
          <label>
            Who attended (names or roles)
            <input value={attendees} onChange={(e) => setAttendees(e.target.value)} />
          </label>
          <label>
            Short note
            <input value={callNote} onChange={(e) => setCallNote(e.target.value)} />
          </label>
          <PhiWarning value={callNote} />
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api.recordScopingCall(qualification.id, {
                  calledOn,
                  attendees,
                  ...(callNote ? { note: callNote } : {}),
                });
                await onChanged();
              })
            }
            data-mutates="true"
          >
            Record scoping call
          </button>
        </details>
      ) : null}
    </section>
  );
}
