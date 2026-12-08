"use client";
import { PageShell } from "../../../components/shell/PageShell.js";
import { useEffect, useState } from "react";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";
import {
  browserContentApi,
  INPUT_TEXT,
  KIND_TEXT,
  REVIEW_TEXT,
  type ContentApi,
  type ContentAsset,
  type Parts,
  type Statement,
} from "../../../lib/content-api.js";
import { AssistantPanel } from "./assistant-panel.js";
import { FindingsPanel } from "./findings-panel.js";

// One content asset (feature 009 US2, US3): the three parts as statements, the claim highlights, the
// findings, the inputs of each personal line, and the review. A fact's text is locked to its claim. Review
// shows only to holders of content.approve and is disabled for the author or with a blocking finding.

function StatementRow({ s, flagged }: { s: Statement; flagged: boolean }) {
  return (
    <li data-flagged={flagged ? "true" : "false"}>
      <span>{KIND_TEXT[s.kind]}: </span>
      {s.kind === "fact" ? (
        <mark title={`Approved claim ${s.claimId ?? ""}`}>{s.text}</mark>
      ) : (
        <span>{s.text}</span>
      )}
      {flagged ? <strong> (flagged)</strong> : null}
      {s.inputs?.length ? (
        <span> · uses: {s.inputs.map((i) => `${INPUT_TEXT[i.kind]} (${i.ref})`).join(", ")}</span>
      ) : null}
    </li>
  );
}

function PartList({
  title,
  list,
  flagged,
}: {
  title: string;
  list: Statement[];
  flagged: Set<string>;
}) {
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      {list.length === 0 ? <p>None.</p> : null}
      <ol>
        {list.map((s) => (
          <StatementRow key={s.id} s={s} flagged={flagged.has(s.id)} />
        ))}
      </ol>
    </section>
  );
}

export function AssetEditor({
  id,
  api = browserContentApi,
  permissions,
  userId,
}: {
  id: string;
  api?: ContentApi;
  permissions: readonly string[];
  userId: string;
}) {
  const [asset, setAsset] = useState<ContentAsset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [draftText, setDraftText] = useState("");
  const [changeReason, setChangeReason] = useState("");
  useEffect(() => {
    let current = true;
    api
      .getAsset(id)
      .then((a) => current && setAsset(a))
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api, id]);
  if (error && !asset) return <p role="alert">{error}</p>;
  if (!asset) return <p>Loading…</p>;
  const v =
    asset.versions.find((x) => x.versionNo === asset.currentVersionNo) ?? asset.versions.at(-1)!;
  const blocking = v.findings.some((f) => f.severity === "blocking");
  const flagged = new Set(
    v.findings.map((f) => f.statementId).filter((x): x is string => Boolean(x)),
  );
  const isAuthor = v.createdBy === userId;
  const review = async (decision: "approved" | "rejected") => {
    setError(null);
    try {
      await api.review(v.id, { decision, ...(reason ? { reason } : {}) });
      setAsset(await api.getAsset(id));
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  };
  const save = async () => {
    setError(null);
    try {
      const parts: Parts = {
        ...v.parts,
        core: [
          ...v.parts.core.filter((s) => s.kind !== "cta"),
          { id: `n${v.parts.core.length + 1}`, kind: "framing", text: draftText },
          ...v.parts.core.filter((s) => s.kind === "cta"),
        ],
      };
      setAsset(await api.saveVersion(asset.id, { parts, changeReason, lockNo: asset.lockNo }));
      setDraftText("");
      setChangeReason("");
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  };
  return (
    <PageShell title={asset.title} purpose="Edit the content and see what must be approved.">
      <p>
        Version {v.versionNo} ·{" "}
        {v.source === "assistant" ? "Drafted by the assistant" : "Written by a person"} ·{" "}
        {REVIEW_TEXT[v.reviewStatus]}
      </p>
      <p>Do not enter patient or personal health information in any field.</p>
      {error ? <p role="alert">{error}</p> : null}
      <PartList title="Core" list={v.parts.core} flagged={flagged} />
      <PartList title="Persona" list={v.parts.persona} flagged={flagged} />
      <PartList title="Account" list={v.parts.account} flagged={flagged} />
      <section aria-label="Claims relied on">
        <h3>Claims relied on</h3>
        <ul>
          {v.reliesOnClaims.map((c) => (
            <li key={c.claimId}>
              {c.claimId}: {c.usable ? "usable" : "no longer usable"}
            </li>
          ))}
        </ul>
      </section>
      <FindingsPanel findings={v.findings} />
      {permissions.includes("content.edit") ? (
        <section aria-label="New version">
          <h3>New version</h3>
          <label>
            Add a framing statement
            <textarea
              value={draftText}
              maxLength={600}
              onChange={(e) => setDraftText(e.target.value)}
            />
          </label>
          <label>
            Why this version changed
            <input value={changeReason} onChange={(e) => setChangeReason(e.target.value)} />
          </label>
          <button
            type="button"
            onClick={() => void save()}
            disabled={!draftText.trim() || changeReason.trim().length < 3}
            data-mutates="true"
          >
            Save version
          </button>
        </section>
      ) : null}
      {permissions.includes("content.edit") ? (
        <AssistantPanel api={api} asset={asset} onDrafted={setAsset} />
      ) : null}
      {permissions.includes("content.approve") ? (
        <section aria-label="Review">
          <h3>Review</h3>
          {isAuthor ? <p>You wrote this version, so another reviewer must review it.</p> : null}
          {blocking ? <p>Resolve the blocking findings before approving.</p> : null}
          <label>
            Reason (needed to reject)
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={isAuthor || blocking}
            onClick={() => void review("approved")}
            data-mutates="true"
          >
            Approve version
          </button>
          <button
            type="button"
            disabled={isAuthor || reason.trim().length < 3}
            onClick={() => void review("rejected")}
            data-mutates="true"
          >
            Reject version
          </button>
        </section>
      ) : null}
    </PageShell>
  );
}
