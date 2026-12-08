"use client";
import { EvidenceDrawer } from "../../../../components/evidence/evidence-drawer.js";
import { useCallback, useEffect, useState } from "react";
import { describeCatalogueError } from "../../../../lib/catalogue-http.js";
import {
  ACTION_LABEL,
  browserIntentApi,
  type AccountIntent,
  type Action,
  type IntentApi,
  type Ref,
} from "../../../../lib/intent-api.js";
import { DecisionControls } from "../../../next-best-actions/decision-controls.js";

// The account's intent (feature 011 FR-028): the assessment's dimensions with their evidence status and
// references, the band, stage and rationale; the current action with why this, why now, why this person and
// what would change it, its supporting and contradictory evidence, alternatives and the removed actions with
// their rules; the decision controls; and the history of actions and decisions.

const DIMENSION_LABEL: Record<string, string> = {
  icp_fit: "ICP fit",
  problem_category: "Problem category",
  external_evidence: "External evidence",
  first_party_engagement: "First-party engagement",
  buyer_confirmed_pain: "Buyer-confirmed pain",
  owner: "Owner",
  champion: "Champion",
  economic_buyer: "Economic buyer",
  urgency: "Urgency",
  funding: "Funding",
  capability: "Capability",
  offer_fit: "Offer fit",
  delivery_capacity: "Delivery capacity",
  supporting_evidence: "Supporting evidence",
  contradictory_evidence: "Contradictory evidence",
  buying_stage: "Buying stage",
  confidence: "Confidence",
  rationale: "Rationale",
};
const refs = (list: Ref[]) =>
  list.length ? list.map((r) => `${r.kind}:${r.id}`).join(", ") : "none";
const asRefs = (list: Ref[], role: "supporting" | "contradicting") =>
  list.map((r) => ({ ...r, role }));
const words = (s: string) => s.replaceAll("_", " ");

export function IntentPanel({
  accountId,
  permissions,
  api = browserIntentApi,
}: {
  accountId: string;
  permissions: readonly string[];
  api?: IntentApi;
}) {
  const [data, setData] = useState<AccountIntent | null>(null);
  const [history, setHistory] = useState<Action[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    let current = true;
    Promise.all([api.accountIntent(accountId), api.history(accountId)])
      .then(([d, h]) => {
        if (!current) return;
        setData(d);
        setHistory(h.actions);
        setError(null);
      })
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api, accountId]);
  useEffect(() => load(), [load]);
  const evaluate = () =>
    api
      .evaluate(accountId)
      .then(() => load())
      .catch((e: unknown) => setError(describeCatalogueError(e)));

  const a = data?.assessment ?? null;
  const act = data?.action ?? null;
  return (
    <section aria-label="Intent">
      <h2>Intent and next best action</h2>
      {error ? <p role="alert">{error}</p> : null}
      {data === null && !error ? <p>Loading…</p> : null}
      {data && !a ? <p>Not evaluated yet.</p> : null}
      {permissions.includes("intent.decide") ? (
        <button type="button" onClick={() => void evaluate()} data-mutates="true">
          Re-evaluate now
        </button>
      ) : null}
      {a ? (
        <div aria-label="Assessment">
          <p>
            Confidence {a.confidence} · stage {words(a.buyingStage)} · version {a.versionNo} · rules{" "}
            {a.rulesVersion}
          </p>
          <p>{a.rationale}</p>
          <dl>
            {Object.entries(a.dimensions)
              .filter(([k]) => k !== "rationale")
              .map(([k, d]) => (
                <div key={k}>
                  <dt>{DIMENSION_LABEL[k] ?? k}</dt>
                  <dd>
                    {d.value ?? "unknown"} ·{" "}
                    <EvidenceDrawer
                      status={d.status}
                      valueLabel={DIMENSION_LABEL[k] ?? k}
                      refs={asRefs(d.refs, "supporting")}
                      permissions={permissions}
                    />
                    <span className="sr-only"> {refs(d.refs)}</span>
                  </dd>
                </div>
              ))}
          </dl>
        </div>
      ) : null}
      {act ? (
        <div aria-label="Current action">
          <h3>
            {ACTION_LABEL[act.action]}
            {act.state === "snoozed" ? ` (snoozed until ${act.snoozedUntil ?? ""})` : ""}
          </h3>
          <p>
            {act.urgency} urgency · review by {act.reviewAt.slice(0, 10)} · owner{" "}
            {words(act.ownerRole)} ·{" "}
            {act.approval === "approve"
              ? "needs approval"
              : act.approval === "decide"
                ? "operator decides"
                : "no approval needed"}{" "}
            ·{" "}
            {act.assisted
              ? `assisted (${act.model ?? ""}, prompt ${act.promptVersion ?? ""})`
              : "chosen by fixed rules"}
          </p>
          <dl>
            <dt>Why this</dt>
            <dd>{act.why.this}</dd>
            <dt>Why now</dt>
            <dd>{act.why.now}</dd>
            <dt>Why this person</dt>
            <dd>{act.why.person}</dd>
            <dt>What would change it</dt>
            <dd>{act.why.wouldChange}</dd>
          </dl>
          <p>
            Supporting evidence: {refs(act.evidenceRefs)}{" "}
            <EvidenceDrawer
              status={act.contradictingRefs.length > 0 ? "contradictory" : "derived_interpretation"}
              valueLabel={`the action ${words(act.action)}`}
              refs={[
                ...asRefs(act.evidenceRefs, "supporting"),
                ...asRefs(act.contradictingRefs, "contradicting"),
              ]}
              permissions={permissions}
            />
          </p>
          <p>Contradictory evidence: {refs(act.contradictingRefs)}</p>
          {act.earlierRejection ? (
            <p>
              Rejected before: {words(act.earlierRejection.reasonCode)} on{" "}
              {act.earlierRejection.decidedAt.slice(0, 10)}.
            </p>
          ) : null}
          {act.alternatives.length ? (
            <>
              <h4>Alternatives</h4>
              <ul aria-label="Alternatives">
                {act.alternatives.map((x) => (
                  <li key={x.action}>
                    {ACTION_LABEL[x.action]}: {x.reason}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <h4>Not allowed now</h4>
          <ul aria-label="Removed actions">
            {act.removed.map((x) => (
              <li key={x.action}>
                {ACTION_LABEL[x.action]}: {words(x.rule)}
              </li>
            ))}
          </ul>
          <DecisionControls
            action={act}
            permissions={permissions}
            api={api}
            onDecided={() => load()}
          />
        </div>
      ) : null}
      {data?.lastDecided?.noLongerAllowed || data?.lastDecided?.inputsChangedAt ? (
        <p role="status">
          The accepted action &quot;{ACTION_LABEL[data.lastDecided.action]}&quot;{" "}
          {data.lastDecided.noLongerAllowed
            ? `is no longer allowed (${words(data.lastDecided.noLongerAllowed)}).`
            : "was decided before the situation changed."}
        </p>
      ) : null}
      {history.length ? (
        <>
          <h3>History</h3>
          <ul aria-label="Intent history">
            {history.map((h) => (
              <li key={h.id}>
                {h.createdAt.slice(0, 10)} · {ACTION_LABEL[h.action]} · {h.state}
                {h.supersededReason ? ` (${words(h.supersededReason)})` : ""}
                {h.decisions
                  .map(
                    (d) =>
                      ` · ${d.decision}${d.reasonCode ? `: ${words(d.reasonCode)}` : ""} by ${d.decidedBy}`,
                  )
                  .join("")}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
