"use client";
import { useCallback, useEffect, useState } from "react";
import { PhiWarning } from "../../../components/phi-warning.js";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";
import {
  DIMENSION_TEXT,
  OUTCOME_TEXT,
  STATUS_TEXT,
  describeValue,
  type Assessment,
  type QualificationApi,
} from "../../../lib/qualification-api.js";
import { useWork } from "../../workshops/[id]/use-work.js";

// The drafting assistant (feature 008, spec FR-016 to FR-019). A draft proposes hypothesised or unknown
// values and a verdict; it can never confirm, and the rules stay authoritative. The pasted notes are not
// stored. Everything works with the assistant off.

export function AssistantPanel({
  qualificationId,
  api,
  onAccepted,
}: {
  qualificationId: string;
  api: QualificationApi;
  onAccepted: () => Promise<void>;
}) {
  const [drafts, setDrafts] = useState<Assessment[]>([]);
  const [notes, setNotes] = useState("");
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const { error, busy, run } = useWork();
  const load = useCallback(async () => {
    try {
      setDrafts((await api.assessments(qualificationId)).items);
      setLoadError(null);
    } catch (e) {
      setLoadError(describeCatalogueError(e));
    }
  }, [api, qualificationId]);
  useEffect(() => {
    void load();
  }, [load]);
  const toggle = (id: string, dimension: string) =>
    setPicked((p) => {
      const have = p[id] ?? [];
      return {
        ...p,
        [id]: have.includes(dimension) ? have.filter((d) => d !== dimension) : [...have, dimension],
      };
    });

  return (
    <section aria-label="Drafting assistant">
      <h2>Assistant draft</h2>
      <p>
        The assistant can propose hypothesised or unknown values. It cannot confirm anything: a
        person confirms. The rules decide whether the account is sales-qualified. Pasted notes are
        not stored.
      </p>
      {loadError ? <p role="alert">{loadError}</p> : null}
      <label>
        Notes to read (no patient information)
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <PhiWarning value={notes} />
      {error ? <p role="alert">{error}</p> : null}
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          run(async () => {
            await api.requestAssessment(qualificationId, notes || undefined);
            setNotes("");
            await load();
          })
        }
        data-mutates="true"
      >
        Ask for a draft
      </button>
      {drafts.map((d) => (
        <article key={d.id} aria-label={`Draft ${d.id}`}>
          <h3>
            Draft verdict: {OUTCOME_TEXT[d.verdict]} · confidence {d.confidence} ·{" "}
            {d.reviewStatus === "unreviewed" ? "needs review" : d.reviewStatus}
          </h3>
          <p>{d.rationale}</p>
          {d.ruleConflict ? (
            <p role="note">
              This draft says qualified, but the rules say the account is not sales-qualified. The
              rule result stands.
            </p>
          ) : null}
          {d.injectionFlagged ? (
            <p role="note">The notes contained instructions to the assistant. They were ignored.</p>
          ) : null}
          {d.outOfDate ? (
            <p role="note">A fact changed after this draft was made. Ask for a new one.</p>
          ) : null}
          <ul aria-label="Proposed values">
            {d.items.map((i) => (
              <li key={i.dimension}>
                {d.reviewStatus === "unreviewed" && !d.outOfDate ? (
                  <input
                    type="checkbox"
                    aria-label={`Accept ${DIMENSION_TEXT[i.dimension] ?? i.dimension}`}
                    checked={(picked[d.id] ?? []).includes(i.dimension)}
                    onChange={() => toggle(d.id, i.dimension)}
                  />
                ) : null}
                {DIMENSION_TEXT[i.dimension] ?? i.dimension}: {STATUS_TEXT[i.status]}{" "}
                {describeValue(i.value)} {i.basis ? `(${i.basis})` : ""}
              </li>
            ))}
          </ul>
          {d.unknowns.length > 0 ? <p>Unknown: {d.unknowns.join("; ")}</p> : null}
          {d.dropped > 0 ? (
            <p>{d.dropped} item(s) were left out because the evidence did not bear them out.</p>
          ) : null}
          {d.reviewStatus === "unreviewed" ? (
            <>
              <button
                type="button"
                disabled={busy || d.outOfDate || (picked[d.id] ?? []).length === 0}
                onClick={() =>
                  run(async () => {
                    await api.acceptAssessment(d.id, picked[d.id] ?? []);
                    await load();
                    await onAccepted();
                  })
                }
                data-mutates="true"
              >
                Accept chosen values as hypotheses
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api.dismissAssessment(d.id);
                    await load();
                  })
                }
                data-mutates="true"
              >
                Dismiss draft
              </button>
            </>
          ) : null}
        </article>
      ))}
    </section>
  );
}
