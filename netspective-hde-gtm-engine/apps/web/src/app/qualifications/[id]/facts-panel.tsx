"use client";
import { useState } from "react";
import { EvidenceBadge } from "../../../components/evidence/evidence-badge.js";
import { qualificationFactLabel } from "../../../lib/evidence-status.js";
import { PhiWarning } from "../../../components/phi-warning.js";
import {
  DIMENSION_TEXT,
  FUNDING_TEXT,
  PERSON_DIMENSIONS,
  STATUS_TEXT,
  describeValue,
  type ConfirmBody,
  type EvidenceBody,
  type Fact,
  type FactBody,
  type FactValue,
  type Qualification,
  type QualificationApi,
  type Source,
} from "../../../lib/qualification-api.js";
import { useWork } from "../../workshops/[id]/use-work.js";

// The ten dimensions, with the budget owner inside the funding path (feature 008, spec FR-002 to FR-009).
// Each fact has its own status, source, evidence and history. A person is typed by name and role, never
// filled from a contact's title. Unknown is shown as unknown, never as a gap or as none. Confirming is a
// separate act for holders of the confirm right. There is no control for an amount, a price, staffing, a
// service level or a warranty.

const SOURCES: Source[] = ["workshop", "call", "email"];

function EvidenceForm({
  qualificationId,
  api,
  onDone,
}: {
  qualificationId: string;
  api: QualificationApi;
  onDone: () => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [source, setSource] = useState<Source>("call");
  const [by, setBy] = useState("");
  const [buyer, setBuyer] = useState(false);
  const [date, setDate] = useState("");
  const { error, busy, run } = useWork();
  const submit = () =>
    run(async () => {
      const body: EvidenceBody = {
        kind: "note",
        note,
        source,
        statedByLabel: by,
        buyerSide: buyer,
        occurredOn: date,
      };
      await api.addEvidence(qualificationId, body);
      setNote("");
      await onDone();
    });
  return (
    <details>
      <summary>Add an evidence note</summary>
      <label>
        What was said (no patient information)
        <textarea value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <PhiWarning value={note} />
      <label>
        Source
        <select value={source} onChange={(e) => setSource(e.target.value as Source)}>
          {SOURCES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
      <label>
        Said by
        <input value={by} onChange={(e) => setBy(e.target.value)} />
      </label>
      <label>
        Date
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label>
        <input type="checkbox" checked={buyer} onChange={(e) => setBuyer(e.target.checked)} />I
        attest that someone at the buyer organisation said this
      </label>
      {error ? <p role="alert">{error}</p> : null}
      <button type="button" disabled={busy} onClick={submit} data-mutates="true">
        Add note
      </button>
    </details>
  );
}

const withoutKey = <T extends object>(value: T, key: string): Partial<T> =>
  Object.fromEntries(Object.entries(value).filter(([k]) => k !== key)) as Partial<T>;

function ValueInputs({
  dimension,
  value,
  onChange,
  statements,
  contactId,
}: {
  dimension: string;
  value: FactValue | undefined;
  onChange: (v: FactValue) => void;
  statements: Qualification["problemStatements"];
  contactId: string;
}) {
  if (PERSON_DIMENSIONS.includes(dimension)) {
    const v = (value ?? { name: "", role: "" }) as {
      name: string;
      role: string;
      contactId?: string;
      inferredRole?: string;
    };
    const set = (change: Partial<typeof v>) =>
      onChange({
        name: v.name ?? "",
        role: v.role ?? "",
        ...(v.contactId ? { contactId: v.contactId } : {}),
        ...(v.inferredRole ? { inferredRole: v.inferredRole } : {}),
        ...change,
      } as FactValue);
    return (
      <>
        <label>
          Name (typed, never taken from a title)
          <input value={v.name ?? ""} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label>
          Role (as the buyer confirmed it)
          <input value={v.role ?? ""} onChange={(e) => set({ role: e.target.value })} />
        </label>
        <label>
          Inferred role (a guess, kept apart; it never counts toward the rules)
          <input
            value={v.inferredRole ?? ""}
            onChange={(e) => {
              const rest = withoutKey(v, "inferredRole");
              onChange({
                ...rest,
                ...(e.target.value ? { inferredRole: e.target.value } : {}),
              } as FactValue);
            }}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={v.contactId === contactId}
            onChange={(e) => {
              const rest = withoutKey(v, "contactId");
              onChange({ ...rest, ...(e.target.checked ? { contactId } : {}) } as FactValue);
            }}
          />
          This is the workshop's contact (link them; the name and role stay as typed)
        </label>
      </>
    );
  }
  if (dimension === "funding_path") {
    const category = (value as { category?: string } | undefined)?.category ?? "";
    return (
      <label>
        Where the money may come from (a label only)
        <select value={category} onChange={(e) => onChange({ category: e.target.value })}>
          <option value="">Choose</option>
          {Object.entries(FUNDING_TEXT).map(([k, t]) => (
            <option key={k} value={k}>
              {t}
            </option>
          ))}
        </select>
      </label>
    );
  }
  if (dimension === "problem") {
    if (statements.length === 0) {
      return <p>Add a problem statement in the buyer's words first, then record or confirm it.</p>;
    }
    const chosen =
      (value as { problemStatementId?: string } | undefined)?.problemStatementId ??
      statements[statements.length - 1]!.id;
    return (
      <label>
        Problem statement
        <select value={chosen} onChange={(e) => onChange({ problemStatementId: e.target.value })}>
          {statements.map((p) => (
            <option key={p.id} value={p.id}>
              {p.revisionNo}. {p.statement}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const text = (value as { text?: string } | undefined)?.text ?? "";
  return (
    <>
      <label>
        {dimension === "impact" ? "What the buyer said (in their words, no figures)" : "Text"}
        <textarea value={text} onChange={(e) => onChange({ text: e.target.value })} />
      </label>
      <PhiWarning value={text} />
    </>
  );
}

function FactCard({
  fact,
  qualification,
  api,
  canEdit,
  canConfirm,
  onChanged,
}: {
  fact: Fact;
  qualification: Qualification;
  api: QualificationApi;
  canEdit: boolean;
  canConfirm: boolean;
  onChanged: () => Promise<void>;
}) {
  const label = DIMENSION_TEXT[fact.dimension] ?? fact.dimension;
  const isFunding = fact.dimension === "funding_path";
  const [status, setStatus] = useState<FactBody["status"]>("hypothesised");
  const [value, setValue] = useState<FactValue | undefined>(fact.value);
  const [basis, setBasis] = useState("");
  const [reason, setReason] = useState("");
  const [source, setSource] = useState<Source>("call");
  const [date, setDate] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [flagging, setFlagging] = useState<string | null>(null);
  const [flagReason, setFlagReason] = useState("");
  const { error, busy, run } = useWork();
  // A problem fact points at one statement; the latest is chosen unless another was picked.
  const latestStatement = qualification.problemStatements.at(-1);
  const effective: FactValue | undefined =
    value ??
    (fact.dimension === "problem" && latestStatement
      ? { problemStatementId: latestStatement.id }
      : undefined);
  const pick = (id: string) =>
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const evidencePicker = (
    <fieldset>
      <legend>Evidence</legend>
      {qualification.evidence.length === 0 ? <p>No evidence yet. Add a note first.</p> : null}
      {qualification.evidence.map((e) => (
        <label key={e.id}>
          <input type="checkbox" checked={chosen.includes(e.id)} onChange={() => pick(e.id)} />
          {e.note ?? "Evidence record"}{" "}
          {e.buyerStatement ? "(buyer statement)" : "(not a buyer statement)"}
        </label>
      ))}
    </fieldset>
  );
  const needsReason = fact.status !== "unknown";
  const record = () =>
    run(async () => {
      const body: FactBody = {
        status,
        ...(status === "hypothesised" && effective ? { value: effective } : {}),
        ...(status === "hypothesised" ? { basis } : {}),
        ...(status === "none" ? { source, occurredOn: date } : {}),
        ...(status !== "unknown" ? { evidenceIds: chosen } : {}),
        ...(needsReason ? { changeReason: reason } : {}),
        lockNo: fact.lockNo,
      };
      await api.recordFact(fact.id, body);
      await onChanged();
    });
  const confirm = () =>
    run(async () => {
      const body: ConfirmBody = {
        source,
        occurredOn: date,
        evidenceIds: chosen,
        ...(effective ? { value: effective } : {}),
        ...(needsReason ? { changeReason: reason } : {}),
        lockNo: fact.lockNo,
      };
      await api.confirmFact(fact.id, body);
      await onChanged();
    });
  const flag = (evidenceId: string) =>
    run(async () => {
      await api.flagEvidence(evidenceId, flagReason);
      setFlagging(null);
      setFlagReason("");
      await onChanged();
    });

  return (
    <article aria-label={label}>
      <h3>
        {label} · {STATUS_TEXT[fact.status]}{" "}
        <EvidenceBadge display={qualificationFactLabel(fact.status)} />
      </h3>
      {fact.needsReview ? (
        <p role="note">Needs review: some evidence was flagged or contradicted.</p>
      ) : null}
      {fact.suppressedPerson ? (
        <p role="note">This person is suppressed or has withdrawn consent. Do not contact them.</p>
      ) : null}
      {fact.status === "unknown" ? (
        <p>Unknown: nothing is recorded yet.</p>
      ) : (
        <p>
          {describeValue(fact.value)}
          {fact.source ? ` · ${fact.source}` : ""}
          {fact.occurredOn ? ` · ${fact.occurredOn}` : ""}
          {fact.basis ? ` · rests on: ${fact.basis}` : ""}
        </p>
      )}
      {fact.value && "name" in fact.value && !fact.value.contactId ? (
        <p role="note">No contact is linked; the name and role are kept as typed.</p>
      ) : null}
      {fact.status === "hypothesised" ? <p>This is a hypothesis, not a confirmed fact.</p> : null}
      {fact.evidence.length > 0 ? (
        <ul aria-label={`${label} evidence`}>
          {fact.evidence.map((e) => (
            <li key={e.id}>
              {e.note ?? "Evidence record"}
              {e.buyerStatement ? " · buyer statement" : " · not a buyer statement"}
              {e.flagged ? " · flagged" : ""}
              {canEdit ? (
                flagging === e.id ? (
                  <>
                    <input
                      aria-label="Why is this contradicted"
                      value={flagReason}
                      onChange={(ev) => setFlagReason(ev.target.value)}
                    />
                    <button type="button" disabled={busy} onClick={() => flag(e.id)}>
                      Flag evidence
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setFlagging(e.id)}>
                    Flag as contradicted
                  </button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <details>
        <summary>History ({fact.history.length})</summary>
        <ol>
          {fact.history.map((h) => (
            <li key={h.versionNo}>
              {STATUS_TEXT[h.status]} · {describeValue(h.value)} · {h.recordedBy} · {h.recordedAt}
              {h.changeReason ? ` · why: ${h.changeReason}` : ""}
              {h.viaAssessmentId ? " · from an assistant draft" : ""}
            </li>
          ))}
        </ol>
      </details>
      {canEdit || canConfirm ? (
        <details>
          <summary>Change {label.toLowerCase()}</summary>
          <label>
            Status to record
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as FactBody["status"])}
            >
              <option value="hypothesised">Hypothesised</option>
              <option value="unknown">Unknown</option>
              {isFunding ? (
                <option value="none">None (confirmed there is no funding)</option>
              ) : null}
            </select>
          </label>
          <ValueInputs
            dimension={fact.dimension}
            value={value}
            onChange={setValue}
            statements={qualification.problemStatements}
            contactId={qualification.contactId}
          />
          {status === "hypothesised" ? (
            <>
              <label>
                What this rests on
                <input value={basis} onChange={(e) => setBasis(e.target.value)} />
              </label>
              <PhiWarning value={basis} />
            </>
          ) : null}
          <label>
            Source
            <select value={source} onChange={(e) => setSource(e.target.value as Source)}>
              {SOURCES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label>
            Date
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          {evidencePicker}
          {needsReason ? (
            <label>
              Why it is changing
              <input value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
          ) : null}
          {error ? <p role="alert">{error}</p> : null}
          {canEdit ? (
            <button type="button" disabled={busy} onClick={record} data-mutates="true">
              Record
            </button>
          ) : null}
          {canConfirm ? (
            <button type="button" disabled={busy} onClick={confirm} data-mutates="true">
              Confirm
            </button>
          ) : null}
        </details>
      ) : null}
    </article>
  );
}

export function FactsPanel({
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
  const canEdit = permissions.includes("qualification.edit");
  const canConfirm = permissions.includes("qualification.confirm");
  const budgetOwner = qualification.fundingPath.budgetOwner;
  const [statement, setStatement] = useState("");
  const { error, busy, run } = useWork();
  return (
    <section aria-label="Qualification facts">
      <h2>The ten dimensions</h2>
      {canEdit ? (
        <>
          <EvidenceForm qualificationId={qualification.id} api={api} onDone={onChanged} />
          <details>
            <summary>Problem statement in the buyer's words</summary>
            {qualification.problemStatements.map((p) => (
              <p key={p.id}>
                {p.revisionNo}. {p.statement}
              </p>
            ))}
            <label>
              New statement (no patient information)
              <textarea value={statement} onChange={(e) => setStatement(e.target.value)} />
            </label>
            <PhiWarning value={statement} />
            {error ? <p role="alert">{error}</p> : null}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api.addProblemStatement(qualification.id, statement);
                  setStatement("");
                  await onChanged();
                })
              }
              data-mutates="true"
            >
              Add statement
            </button>
          </details>
        </>
      ) : null}
      {qualification.facts.map((f) => (
        <div key={f.id}>
          <FactCard
            fact={f}
            qualification={qualification}
            api={api}
            canEdit={canEdit}
            canConfirm={canConfirm}
            onChanged={onChanged}
          />
          {f.dimension === "funding_path" ? (
            <FactCard
              fact={budgetOwner}
              qualification={qualification}
              api={api}
              canEdit={canEdit}
              canConfirm={canConfirm}
              onChanged={onChanged}
            />
          ) : null}
        </div>
      ))}
      {qualification.fundingPath.signalContext.length > 0 ? (
        <aside aria-label="Funding signals, context only">
          <h3>Funding signals (context only, never a status)</h3>
          <ul>
            {qualification.fundingPath.signalContext.map((s) => (
              <li key={s.signalId}>{s.summary}</li>
            ))}
          </ul>
        </aside>
      ) : null}
    </section>
  );
}
