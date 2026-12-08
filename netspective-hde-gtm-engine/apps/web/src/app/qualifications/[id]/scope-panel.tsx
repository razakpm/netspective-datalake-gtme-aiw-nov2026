"use client";
import { useCallback, useEffect, useState } from "react";
import { PhiWarning } from "../../../components/phi-warning.js";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";
import {
  CONDITION_TEXT,
  ENGAGEMENT_TEXT,
  type Qualification,
  type QualificationApi,
  type ScopeContent,
  type ScopeRequest,
} from "../../../lib/qualification-api.js";
import { useWork } from "../../workshops/[id]/use-work.js";

// The scope request for a paid engagement (feature 008, spec FR-020 to FR-024). Created only while the
// account is sales-qualified. It holds what is in scope and nothing about a price, staffing, a service level
// or a warranty, and creating one sends nothing. An Input Audit starts from the workshop's draft scope and
// holds one use case and one or two sources.

const list = (value: string) =>
  value
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

function ScopeForm({
  initial,
  submitLabel,
  withReason,
  onSubmit,
  busy,
  error,
}: {
  initial: ScopeContent;
  submitLabel: string;
  withReason: boolean;
  onSubmit: (content: ScopeContent, changeReason: string) => void;
  busy: boolean;
  error: string | null;
}) {
  const [formats, setFormats] = useState(initial.formats.join("\n"));
  const [sources, setSources] = useState(initial.sources.join("\n"));
  const [senders, setSenders] = useState(initial.senders.join("\n"));
  const [useCase, setUseCase] = useState(initial.useCase);
  const [environment, setEnvironment] = useState(initial.environment);
  const [reason, setReason] = useState("");
  return (
    <div>
      <label>
        Formats (one per line)
        <textarea value={formats} onChange={(e) => setFormats(e.target.value)} />
      </label>
      <label>
        Sources (one per line)
        <textarea value={sources} onChange={(e) => setSources(e.target.value)} />
      </label>
      <label>
        Senders (one per line)
        <textarea value={senders} onChange={(e) => setSenders(e.target.value)} />
      </label>
      <label>
        Use case
        <input value={useCase} onChange={(e) => setUseCase(e.target.value)} />
      </label>
      <label>
        Environment (a name or a type only, no link or host)
        <input value={environment} onChange={(e) => setEnvironment(e.target.value)} />
      </label>
      <PhiWarning value={`${formats}\n${sources}\n${senders}\n${useCase}\n${environment}`} />
      {withReason ? (
        <label>
          Why this is changing
          <input value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          onSubmit(
            {
              formats: list(formats),
              sources: list(sources),
              senders: list(senders),
              useCase,
              environment,
            },
            reason,
          )
        }
      >
        {submitLabel}
      </button>
    </div>
  );
}

export function ScopePanel({
  qualification,
  api,
  permissions,
}: {
  qualification: Qualification;
  api: QualificationApi;
  permissions: readonly string[];
}) {
  const canEdit = permissions.includes("scope.requests.edit");
  const type =
    qualification.offerId === "offer-6"
      ? "input_audit"
      : qualification.offerId === "offer-1"
        ? "sender_readiness_sprint"
        : null;
  const [requests, setRequests] = useState<ScopeRequest[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [withdrawReason, setWithdrawReason] = useState("");
  const { error, busy, run } = useWork();
  const load = useCallback(async () => {
    try {
      setRequests((await api.scopeRequests(qualification.id)).items);
      setLoadError(null);
    } catch (e) {
      setLoadError(describeCatalogueError(e));
    }
  }, [api, qualification.id]);
  useEffect(() => {
    void load();
  }, [load]);
  if (type === null) return null;
  const open = requests.find((r) => r.state === "requested");
  const unmet = qualification.evaluation.conditions.filter((c) => !c.met);
  const suggested = qualification.suggestedScope;
  const start: ScopeContent = {
    formats: [],
    sources: suggested?.sources ?? [],
    senders: [],
    useCase: suggested?.useCase ?? "",
    environment: "",
  };
  return (
    <section aria-label="Scope request">
      <h2>Scope request: {ENGAGEMENT_TEXT[type]}</h2>
      <p>
        A scope request records what is in scope. It carries no price, staffing, service level or
        warranty, and nothing is sent to the buyer.
      </p>
      {loadError ? <p role="alert">{loadError}</p> : null}
      {requests.map((r) => (
        <article key={r.id} aria-label={`Scope request ${r.currentRevisionNo}`}>
          <h3>
            {r.state === "withdrawn" ? "Withdrawn" : "Open"} · revision {r.currentRevisionNo}
          </h3>
          {r.notice === "no_longer_supported" ? (
            <p role="note">
              No longer supported by the qualification. It cannot be revised, and can be withdrawn.
            </p>
          ) : null}
          {r.withdrawReason ? <p>Withdrawn because: {r.withdrawReason}</p> : null}
          {r.revisions.at(-1) ? (
            <p>
              {r.revisions.at(-1)!.useCase} · sources: {r.revisions.at(-1)!.sources.join(", ")} ·
              environment: {r.revisions.at(-1)!.environment}
            </p>
          ) : null}
          {canEdit && r.state === "requested" ? (
            <>
              {r.supported ? (
                <ScopeForm
                  initial={r.revisions.at(-1) ?? start}
                  submitLabel="Save a new revision"
                  withReason
                  busy={busy}
                  error={error}
                  onSubmit={(content, changeReason) =>
                    run(async () => {
                      await api.reviseScopeRequest(r.id, {
                        ...content,
                        changeReason,
                        lockNo: r.lockNo,
                      });
                      await load();
                    })
                  }
                />
              ) : null}
              <label>
                Why withdraw it
                <input value={withdrawReason} onChange={(e) => setWithdrawReason(e.target.value)} />
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api.withdrawScopeRequest(r.id, {
                      reason: withdrawReason,
                      lockNo: r.lockNo,
                    });
                    await load();
                  })
                }
                data-mutates="true"
              >
                Withdraw request
              </button>
            </>
          ) : null}
        </article>
      ))}
      {!open && canEdit ? (
        qualification.evaluation.sqlMet ? (
          <ScopeForm
            initial={start}
            submitLabel={`Create ${ENGAGEMENT_TEXT[type]} request`}
            withReason={false}
            busy={busy}
            error={error}
            onSubmit={(content) =>
              run(async () => {
                await api.createScopeRequest({
                  ...content,
                  qualificationId: qualification.id,
                  engagementTypeKey: type,
                });
                await load();
              })
            }
          />
        ) : (
          <div>
            <p>A scope request can be made once the account is sales-qualified. Still unmet:</p>
            <ul>
              {unmet.map((c) => (
                <li key={c.key}>{CONDITION_TEXT[c.key] ?? c.key}</li>
              ))}
            </ul>
          </div>
        )
      ) : null}
    </section>
  );
}
