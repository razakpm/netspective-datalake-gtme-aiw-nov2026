"use client";
import { PageShell } from "../../components/shell/PageShell.js";
import { useCallback, useEffect, useState } from "react";
import { describeCatalogueError } from "../../lib/catalogue-http.js";
import {
  BACKWARD_REASONS,
  CLOSING,
  FORWARD_REASONS,
  REASONS_BY_RESULT,
  STAGES,
  STAGE_LABEL,
  browserPipelineApi,
  type MoveBody,
  type OpportunityDetail,
  type PipelineApi,
  type Stage,
} from "../../lib/pipeline-api.js";

// One opportunity (feature 012, FR-004 to FR-009, FR-018 to FR-022): its stage history with who and how, the
// qualification events, outcomes and feedback, and the controls a person may use. Each control shows only with its
// right, and the API enforces every right again. The commercial value is shown only to people who may see it, and
// only ever as a buyer-confirmed amount: no forecast, weighted value or probability exists.
const reasonsFor = (from: Stage, to: Stage): readonly string[] =>
  CLOSING.includes(to)
    ? (REASONS_BY_RESULT[to] ?? [])
    : STAGES.indexOf(to) < STAGES.indexOf(from)
      ? BACKWARD_REASONS
      : FORWARD_REASONS;
const MODE_LABEL: Record<string, string> = {
  auto: "automatic",
  inferred: "inferred from a later stage",
  backfilled: "backfilled at go-live",
  manual: "by a person",
};

export function OpportunityView({
  id,
  permissions,
  api = browserPipelineApi,
}: {
  id: string;
  permissions: readonly string[];
  api?: PipelineApi;
}) {
  const [detail, setDetail] = useState<OpportunityDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [to, setTo] = useState<Stage | "">("");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [offerKey, setOfferKey] = useState("");
  const [revisitOn, setRevisitOn] = useState("");
  const [feedback, setFeedback] = useState("");
  const [correction, setCorrection] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [evidenceId, setEvidenceId] = useState("");
  const can = (p: string) => permissions.includes(p);

  const load = useCallback(() => {
    let current = true;
    api
      .getOpportunity(id)
      .then((d) => current && (setDetail(d), setError(null)))
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api, id]);
  useEffect(() => load(), [load]);
  const run = (fn: () => Promise<unknown>) =>
    fn()
      .then(() => api.getOpportunity(id))
      .then((d) => (setDetail(d), setError(null)))
      .catch((e: unknown) => setError(describeCatalogueError(e)));

  if (!detail) return <div>{error ? <p role="alert">{error}</p> : <p>Loading…</p>}</div>;
  const closing = to !== "" && CLOSING.includes(to);
  const closed = detail.state === "closed";
  const submitMove = () => {
    if (to === "") return;
    const body: MoveBody = {
      to,
      reasonCode: reason,
      ...(notes ? { notes } : {}),
      ...(closing
        ? {
            outcome: {
              ...(offerKey ? { offerKey } : {}),
              ...(to === "deferred" && revisitOn ? { revisitOn } : {}),
            },
          }
        : {}),
    };
    void run(() => api.moveOpportunityStage(id, body));
  };
  return (
    <PageShell
      title={detail.accountName}
      purpose="One opportunity: its stage, outcomes and the evidence behind them."
    >
      <p>
        Stage: <strong>{STAGE_LABEL(detail.stage)}</strong> ({detail.state})
        {detail.offerKey ? ` · ${detail.offerKey}` : ""}
      </p>
      {detail.flags.includes("trigger_corrected") ? (
        <p role="note">
          A record that triggered a stage was corrected. The stage did not move back: the owner
          decides.
        </p>
      ) : null}
      {detail.flags.includes("icp_excluded") ? (
        <p role="note">
          This account is now excluded by its ICP fit. Record it as disqualified if that is right.
        </p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}

      {can("opportunities.value.read") && "value" in detail ? (
        <section aria-label="Buyer-confirmed value">
          <h2>Buyer-confirmed value</h2>
          {detail.value ? (
            <p>
              {detail.value.amountMinor} {detail.value.currency} (minor units) · evidence{" "}
              {detail.value.evidence.kind} {detail.value.evidence.id}
            </p>
          ) : (
            <p>No value recorded.</p>
          )}
        </section>
      ) : null}

      <section aria-label="Stage history">
        <h2>Stage history</h2>
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>From</th>
              <th>To</th>
              <th>How</th>
              <th>By</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {detail.history.map((h) => (
              <tr key={h.id}>
                <td>{h.occurredAt.slice(0, 10)}</td>
                <td>{h.fromStage ? STAGE_LABEL(h.fromStage) : "—"}</td>
                <td>{STAGE_LABEL(h.toStage)}</td>
                <td>{MODE_LABEL[h.mode] ?? h.mode}</td>
                <td>{h.actorType === "system" ? "System" : "A person"}</td>
                <td>{h.reasonCode ? h.reasonCode.replace(/_/g, " ") : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-label="Qualification events">
        <h2>Qualification events</h2>
        {detail.qualificationEvents.length === 0 ? <p>None yet.</p> : null}
        <ul>
          {detail.qualificationEvents.map((e) => (
            <li key={e.id}>
              {e.item.replace(/_/g, " ")}: {e.oldStatus ?? "—"} → {e.newStatus}
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Outcomes">
        <h2>Outcomes</h2>
        {detail.outcomes.length === 0 ? <p>None yet.</p> : null}
        <ul>
          {detail.outcomes.map((o) => (
            <li key={o.id}>
              {o.result} · {o.reasonCode.replace(/_/g, " ")}
              {o.revisitOn ? ` · revisit ${o.revisitOn}` : ""}
              {o.correctsId ? ` · corrects an earlier outcome (${o.correctionReason})` : ""}
              {o.hypotheses.length
                ? ` · ${o.hypotheses.map((h) => `${h.verdict} ${h.hypothesisId}`).join(", ")}`
                : ""}
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Feedback">
        <h2>Feedback</h2>
        {detail.feedback.length === 0 ? <p>None yet.</p> : null}
        <ul>
          {detail.feedback.map((f) => (
            <li key={f.id}>
              {f.subjectKind}: {f.summary} (
              {f.evidenceStatus === "buyer_confirmed" ? "buyer-confirmed" : "observed"})
            </li>
          ))}
        </ul>
      </section>

      {can("opportunities.edit") && !closed ? (
        <section aria-label="Move">
          <h2>Move</h2>
          <label>
            Move to
            <select
              value={to}
              onChange={(e) => {
                setTo(e.target.value as Stage);
                setReason("");
              }}
            >
              <option value="">Choose a stage</option>
              {STAGES.filter((s) => s !== detail.stage).map((s) => (
                <option key={s} value={s}>
                  {STAGE_LABEL(s)}
                </option>
              ))}
            </select>
          </label>
          {to !== "" ? (
            <label>
              Reason
              <select value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">Choose a reason</option>
                {reasonsFor(detail.stage, to).map((r) => (
                  <option key={r} value={r}>
                    {r.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label>
            Notes
            <input value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} />
          </label>
          {closing ? (
            <>
              <label>
                Offer
                <input value={offerKey} onChange={(e) => setOfferKey(e.target.value)} />
              </label>
              {to === "deferred" ? (
                <label>
                  Revisit on
                  <input
                    type="date"
                    value={revisitOn}
                    onChange={(e) => setRevisitOn(e.target.value)}
                  />
                </label>
              ) : null}
            </>
          ) : null}
          <button type="button" disabled={to === "" || reason === ""} onClick={submitMove}>
            {closing ? "Close and record the outcome" : "Move"}
          </button>
        </section>
      ) : null}

      {can("opportunities.edit") ? (
        <section aria-label="Record feedback">
          <h2>Record feedback</h2>
          <label>
            Feedback
            <input value={feedback} maxLength={500} onChange={(e) => setFeedback(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={feedback === ""}
            onClick={() =>
              void run(() =>
                api.recordFeedback(id, {
                  subjectKind: "offer",
                  subjectId: detail.offerKey ?? "offer",
                  source: "internal_observation",
                  summary: feedback,
                }),
              ).then(() => setFeedback(""))
            }
          >
            Record feedback
          </button>
        </section>
      ) : null}

      {can("opportunities.edit") && detail.outcomes.length > 0 ? (
        <section aria-label="Correct the outcome">
          <h2>Correct the outcome</h2>
          <label>
            Why it is being corrected
            <input
              value={correction}
              maxLength={300}
              onChange={(e) => setCorrection(e.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={correction.length < 3}
            onClick={() =>
              void run(() =>
                api.correctOutcome(id, {
                  correctsId: detail.outcomes[detail.outcomes.length - 1]!.id,
                  correctionReason: correction,
                }),
              ).then(() => setCorrection(""))
            }
          >
            Record correction
          </button>
        </section>
      ) : null}

      {can("opportunities.value.record") ? (
        <section aria-label="Record a buyer-confirmed value">
          <h2>Record a buyer-confirmed value</h2>
          <label>
            Amount (minor units)
            <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label>
            Currency
            <input
              value={currency}
              maxLength={3}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            />
          </label>
          <label>
            Buyer statement
            <input value={evidenceId} onChange={(e) => setEvidenceId(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={!/^\d+$/.test(amount) || evidenceId === ""}
            onClick={() =>
              void run(() =>
                api.recordOpportunityValue(id, {
                  amountMinor: Number(amount),
                  currency,
                  evidence: { kind: "buyer_statement", id: evidenceId },
                }),
              )
            }
            data-mutates="true"
          >
            Record value
          </button>
        </section>
      ) : null}
    </PageShell>
  );
}
