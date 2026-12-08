"use client";
import { PageShell } from "../../components/shell/PageShell.js";
import { HypothesisLabel, type TargetStatus } from "../../components/evidence/hypothesis-label.js";
import { useCallback, useEffect, useState } from "react";
import { describeCatalogueError } from "../../lib/catalogue-http.js";
import {
  browserPipelineApi,
  type DecisionBody,
  type ExperimentDetail,
  type PipelineApi,
} from "../../lib/pipeline-api.js";

// One validation experiment (feature 012, FR-010 to FR-017): its phases and targets (labelled as hypotheses), the
// cohort with contactability computed now, the evaluation of every pass-bar criterion with the records behind it, and
// the decision form. Only a person holding the restricted decision right sees the form, and "pass" is not offered
// unless every criterion is met (the API refuses it too, with no override). Nothing here sends a message.
const STATE_LABEL: Record<string, string> = {
  met: "met",
  not_met: "not met",
  incomplete: "incomplete",
};
const CRITERION_LABEL: Record<string, string> = {
  sessions_held: "Sessions held",
  delay_and_owner: "Delay and owner named",
  agree_to_scoping: "Agree to scoping",
  funding_path: "Funding path",
};
const WHY: Record<string, string> = {
  not_met: "a criterion is not met",
  incomplete: "records needed to count a criterion are missing",
};

const targetStatus = (s: string): TargetStatus =>
  s === "measured" || s === "replaced" ? s : "hypothesis";

export function ExperimentView({
  id,
  permissions,
  api = browserPipelineApi,
}: {
  id: string;
  permissions: readonly string[];
  api?: PipelineApi;
}) {
  const [detail, setDetail] = useState<ExperimentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [decision, setDecision] = useState<DecisionBody["decision"]>("inconclusive");
  const [rationale, setRationale] = useState("");
  const [fallback, setFallback] = useState("");
  const [newEndsOn, setNewEndsOn] = useState("");
  const [note, setNote] = useState("");
  const can = (p: string) => permissions.includes(p);
  const load = useCallback(() => {
    let current = true;
    api
      .getExperiment(id)
      .then((d) => current && (setDetail(d), setError(null)))
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api, id]);
  useEffect(() => load(), [load]);
  const run = (fn: () => Promise<unknown>) =>
    fn()
      .then(() => api.getExperiment(id))
      .then((d) => (setDetail(d), setError(null)))
      .catch((e: unknown) => setError(describeCatalogueError(e)));

  if (!detail) return <div>{error ? <p role="alert">{error}</p> : <p>Loading…</p>}</div>;
  const criteria = detail.evaluation.criteria;
  const blocked = criteria.find((c) => c.state !== "met");
  const decidable = detail.state === "running" || detail.state === "awaiting_decision";
  const canPass = blocked === undefined;
  const submit = () =>
    void run(() =>
      api.decideExperiment(id, {
        decision,
        rationale,
        ...(fallback ? { fallback } : {}),
        ...(decision === "extend" ? { newEndsOn } : {}),
      }),
    );
  return (
    <PageShell
      title={detail.name}
      purpose="One validation experiment: its design, evidence and decision."
    >
      <p>
        {detail.state.replace(/_/g, " ")}
        {detail.startedOn ? ` · ${detail.startedOn} to ${detail.endsOn ?? "?"}` : " · not started"}
      </p>
      <p>{detail.hypothesis}</p>
      {error ? <p role="alert">{error}</p> : null}

      <section aria-label="Design">
        <h2>Design</h2>
        <ul>
          {detail.design.phases.map((p) => (
            <li key={p.key}>
              {p.label}: days {p.fromDay} to {p.toDay}
            </li>
          ))}
          <li>
            Contacts: {detail.design.contactTarget.min} to {detail.design.contactTarget.max}{" "}
            <HypothesisLabel
              status={targetStatus(detail.design.contactTarget.status)}
              source="Experiment design"
            />
          </li>
          <li>
            Sessions: {detail.design.sessionTarget.min} to {detail.design.sessionTarget.max}{" "}
            <HypothesisLabel
              status={targetStatus(detail.design.sessionTarget.status)}
              source="Experiment design"
            />
          </li>
          <li>Interview script: {detail.design.interviewScript.text}</li>
        </ul>
      </section>

      <section aria-label="Evaluation">
        <h2>Evaluation</h2>
        <p>
          Contact attempts {detail.evaluation.contactAttempts}
          {detail.evaluation.contactTarget
            ? ` of ${detail.evaluation.contactTarget.min} to ${detail.evaluation.contactTarget.max}`
            : ""}{" "}
          · sessions booked {detail.evaluation.sessionsBooked} · computed{" "}
          {detail.evaluation.computedAt.slice(0, 10)}
        </p>
        <ul>
          {criteria.map((c) => {
            const meta = detail.passBar.find((p) => p.key === c.key);
            return (
              <li key={c.key}>
                <strong>{CRITERION_LABEL[c.key] ?? c.key}</strong>: {STATE_LABEL[c.state]} (
                {c.count} of {c.threshold}
                {meta ? `, ${meta.status}` : ""})
                {c.missing && c.missing.length ? ` · missing records: ${c.missing.join(", ")}` : ""}
                {c.recordIds.length ? ` · counted: ${c.recordIds.join(", ")}` : ""}
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-label="Cohort">
        <h2>Cohort</h2>
        <ul>
          {detail.cohort.map((m) => (
            <li key={m.id}>
              {m.accountId}
              {m.contactId ? ` · ${m.contactId}` : ""}
              {m.contactable
                ? ""
                : ` · not contactable (${(m.notContactableReason ?? "unknown").replace(/_/g, " ")})`}
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Observations">
        <h2>Observations</h2>
        <ul>
          {detail.observations.map((o) => (
            <li key={o.id}>
              {o.observedOn} · {o.kind.replace(/_/g, " ")} · {o.text}
            </li>
          ))}
        </ul>
        {can("experiments.manage") && detail.state !== "decided" ? (
          <>
            <label>
              Note
              <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
            </label>
            <button
              type="button"
              disabled={note === ""}
              onClick={() =>
                void run(() =>
                  api.recordExperimentObservation(id, {
                    kind: "note",
                    text: note,
                    observedOn: new Date().toISOString().slice(0, 10),
                  }),
                ).then(() => setNote(""))
              }
            >
              Record note
            </button>
          </>
        ) : null}
      </section>

      {detail.revisions.length ? (
        <section aria-label="Revisions">
          <h2>Revisions</h2>
          <ul>
            {detail.revisions.map((r) => (
              <li key={r.versionNo}>
                Version {r.versionNo} · {r.reason}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-label="Decisions">
        <h2>Decisions</h2>
        {detail.decisions.length === 0 ? <p>No decision recorded.</p> : null}
        <ul>
          {detail.decisions.map((d) => (
            <li key={d.id}>
              {d.decision} · {d.rationale}
              {d.fallback ? ` · fallback ${d.fallback.replace(/_/g, " ")}` : ""}
            </li>
          ))}
        </ul>
      </section>

      {can("experiments.decide") && decidable ? (
        <section aria-label="Record a decision">
          <h2>Record a decision</h2>
          <label>
            Decision
            <select
              value={decision}
              onChange={(e) => setDecision(e.target.value as DecisionBody["decision"])}
            >
              <option value="pass" disabled={!canPass}>
                Pass
              </option>
              <option value="fail">Fail</option>
              <option value="inconclusive">Inconclusive</option>
              <option value="extend">Extend</option>
            </select>
          </label>
          {!canPass && blocked ? (
            <p role="note">
              Pass is not available: {WHY[blocked.state] ?? "a criterion is not met"}. There is no
              override.
            </p>
          ) : null}
          {decision === "extend" ? (
            <label>
              New end date
              <input type="date" value={newEndsOn} onChange={(e) => setNewEndsOn(e.target.value)} />
            </label>
          ) : null}
          <label>
            Fallback
            <select value={fallback} onChange={(e) => setFallback(e.target.value)}>
              <option value="">None</option>
              <option value="prioritise_offer6_icp2">Prioritise Offer 6 / ICP 2</option>
              <option value="benchmark_or_program_scoping">
                Consider benchmark or program-level scoping
              </option>
            </select>
          </label>
          <label>
            Rationale
            <textarea
              value={rationale}
              maxLength={1000}
              onChange={(e) => setRationale(e.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={
              rationale.length < 10 ||
              (decision === "extend" && newEndsOn === "") ||
              (decision === "pass" && !canPass)
            }
            onClick={submit}
            data-mutates="true"
          >
            Record decision
          </button>
        </section>
      ) : null}
    </PageShell>
  );
}
