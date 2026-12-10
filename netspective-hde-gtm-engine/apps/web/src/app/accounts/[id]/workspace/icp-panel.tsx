"use client";
import { useCallback, useEffect, useState } from "react";
import { FormError, errorProps } from "../../../../components/shell/FormError.js";
import { MutatingAction } from "../../../../components/shell/MutatingAction.js";
import { Button } from "../../../../components/ui/button.js";
import { Input } from "../../../../components/ui/input.js";
import { Label } from "../../../../components/ui/label.js";
import { describeCatalogueError } from "../../../../lib/catalogue-http.js";
import {
  browserIcpApi,
  latestByIcp,
  type Assessment,
  type IcpApi,
} from "../../../../lib/icp-api.js";

// ICP fit detail (feature 002 US3/US4, task T099, SC-008): per ICP the rule result with met and unmet
// criteria, missing information, contradictions, confidence and the definition version, on one screen. An AI
// suggestion, when stored, is shown apart and labelled advisory; it never changes the rule result. An
// administrator can grant or revoke an exclusion override with a written rationale.
const words = (s: string) => s.replaceAll("_", " ");
const ICP_LABEL = {
  icp1: "ICP 1 (exchange or program operator)",
  icp2: "ICP 2 (mid-size health system)",
};

export function IcpPanel({
  accountId,
  permissions,
  api = browserIcpApi,
}: {
  accountId: string;
  permissions: readonly string[];
  api?: IcpApi;
}) {
  const [items, setItems] = useState<Assessment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | undefined>();
  const load = useCallback(() => {
    let current = true;
    api
      .history(accountId)
      .then((r) => current && (setItems(r.items), setError(null)))
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api, accountId]);
  useEffect(() => load(), [load]);

  async function assess() {
    try {
      await api.assess(accountId);
      setMessage("Assessed under the active ICP definitions.");
      load();
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  }

  const latest = latestByIcp(items ?? []);
  const excluded = latest.some((a) => a.status === "excluded");
  return (
    <section aria-label="ICP fit">
      <h2>ICP fit</h2>
      {message ? <p role="status">{message}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {items === null && !error ? <p>Loading…</p> : null}
      {items?.length === 0 ? <p>Not assessed yet.</p> : null}
      <MutatingAction permission="icp.assess" permissions={permissions}>
        <Button onClick={() => void assess()} data-mutates="true">
          Assess now
        </Button>
      </MutatingAction>
      {latest.map((a) => (
        <article
          key={a.id}
          aria-label={ICP_LABEL[a.icp]}
          className="mt-2 rounded border border-border p-3"
        >
          <h3 className="font-semibold">
            {ICP_LABEL[a.icp]}: {a.status}
          </h3>
          <p>
            Confidence {a.confidence} · definition version {a.definitionVersion} · assessed{" "}
            {a.assessedAt.slice(0, 10)} · rule result (authoritative)
          </p>
          <ul>
            {a.basis.map((b) => (
              <li key={b.ref}>{b.ref}</li>
            ))}
          </ul>
          {a.met.length > 0 ? <p>Met: {a.met.map((c) => c.label).join("; ")}</p> : null}
          {a.unmet.length > 0 ? <p>Not met: {a.unmet.map((c) => c.label).join("; ")}</p> : null}
          {a.missing.length > 0 ? (
            <p>Missing information: {a.missing.map(words).join(", ")}</p>
          ) : null}
          {a.contradictory.length > 0 ? (
            <p>Contradictory evidence: {a.contradictory.map(words).join(", ")}</p>
          ) : null}
          {a.aiSuggestion ? (
            <p className="text-text-muted">
              {a.aiSuggestion.label}: suggests {a.aiSuggestion.suggestedStatus}.{" "}
              {a.aiSuggestion.rationale}
            </p>
          ) : null}
        </article>
      ))}
      {excluded ? (
        <MutatingAction permission="icp.override" permissions={permissions}>
          <OverrideForm
            onSave={async (action, rationale) => {
              await api.setOverride(accountId, action, rationale);
              setMessage(action === "grant" ? "Override granted." : "Override revoked.");
            }}
          />
        </MutatingAction>
      ) : null}
    </section>
  );
}

function OverrideForm({
  onSave,
}: {
  onSave: (action: "grant" | "revoke", rationale: string) => Promise<void>;
}) {
  const [rationale, setRationale] = useState("");
  const [error, setError] = useState<string | undefined>();
  async function save(action: "grant" | "revoke") {
    if (rationale.trim().length < 10)
      return setError("Write a rationale of at least 10 characters.");
    try {
      await onSave(action, rationale.trim());
      setRationale("");
      setError(undefined);
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  }
  return (
    <div className="mt-2">
      <Label htmlFor="override-rationale">Exclusion override rationale</Label>
      <Input
        id="override-rationale"
        {...errorProps("override-rationale", error)}
        value={rationale}
        maxLength={1000}
        onChange={(e) => setRationale(e.target.value)}
      />
      <FormError fieldId="override-rationale" message={error} />
      <Button onClick={() => void save("grant")} data-mutates="true">
        Grant override
      </Button>
      <Button onClick={() => void save("revoke")} data-mutates="true">
        Revoke override
      </Button>
    </div>
  );
}
