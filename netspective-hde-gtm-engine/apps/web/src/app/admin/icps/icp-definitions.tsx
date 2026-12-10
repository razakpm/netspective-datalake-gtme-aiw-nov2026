"use client";
import { useCallback, useEffect, useState } from "react";
import { FormError, errorProps } from "../../../components/shell/FormError.js";
import { MutatingAction } from "../../../components/shell/MutatingAction.js";
import { PageShell } from "../../../components/shell/PageShell.js";
import { Button } from "../../../components/ui/button.js";
import { Label } from "../../../components/ui/label.js";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";
import { browserIcpApi, type IcpApi, type IcpDefinition } from "../../../lib/icp-api.js";

// ICP definitions (feature 002 FR-036 to FR-039, task T099): every version with its state, newest first. An
// edit saves a new inactive draft; activation is a separate administrator step that retires the previous
// version and leaves earlier assessments untouched. Every definition is labelled a hypothesis.
export function IcpDefinitions({
  permissions,
  api = browserIcpApi,
}: {
  permissions: readonly string[];
  api?: IcpApi;
}) {
  const [items, setItems] = useState<IcpDefinition[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | undefined>();
  const [editing, setEditing] = useState<IcpDefinition | null>(null);
  const load = useCallback(() => {
    let current = true;
    api
      .definitions()
      .then((r) => current && (setItems(r.items), setError(null)))
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api]);
  useEffect(() => load(), [load]);

  async function activate(d: IcpDefinition) {
    try {
      await api.activate(d.id);
      setMessage(`${d.icp.toUpperCase()} version ${d.version} is now active.`);
      load();
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  }

  return (
    <PageShell
      title="ICP definitions"
      purpose="The rules each ICP is assessed by. Every version is kept; only one is active per ICP."
    >
      {message ? <p role="status">{message}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {items === null && !error ? <p role="status">Loading definitions</p> : null}
      {items && items.length > 0 ? (
        <table>
          <caption className="text-left font-semibold">Versions</caption>
          <thead>
            <tr>
              <th scope="col">ICP</th>
              <th scope="col">Version</th>
              <th scope="col">State</th>
              <th scope="col">Label</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((d) => (
              <tr key={d.id}>
                <td>{d.icp.toUpperCase()}</td>
                <td>{d.version}</td>
                <td>{d.state}</td>
                <td>{d.statusLabel}</td>
                <td>
                  <MutatingAction permission="icp.manage" permissions={permissions}>
                    <Button onClick={() => setEditing(d)} data-mutates="true">
                      Edit as new draft
                    </Button>
                  </MutatingAction>
                  {d.state === "draft" ? (
                    <MutatingAction permission="icp.manage" permissions={permissions}>
                      <Button onClick={() => void activate(d)} data-mutates="true">
                        Activate
                      </Button>
                    </MutatingAction>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {editing ? (
        <DraftEditor
          base={editing}
          api={api}
          onDone={(m) => {
            setEditing(null);
            setMessage(m);
            load();
          }}
          onCancel={() => setEditing(null)}
        />
      ) : null}
    </PageShell>
  );
}

function DraftEditor({
  base,
  api,
  onDone,
  onCancel,
}: {
  base: IcpDefinition;
  api: IcpApi;
  onDone: (m: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(JSON.stringify(base.rules, null, 2));
  const [error, setError] = useState<string | undefined>();
  async function save() {
    let rules: unknown;
    try {
      rules = JSON.parse(text);
    } catch {
      return setError("The rules are not valid JSON.");
    }
    try {
      const saved = await api.createDefinition(base.icp, rules);
      onDone(`Saved ${saved.icp.toUpperCase()} version ${saved.version} as a draft.`);
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  }
  return (
    <section aria-label="New draft" className="mt-3 rounded border border-border p-3">
      <h2 className="font-semibold">
        New draft of {base.icp.toUpperCase()} (from version {base.version})
      </h2>
      <p className="text-sm text-text-muted">
        A definition with no criteria, or one that cannot be evaluated, is refused.
      </p>
      <Label htmlFor="icp-rules">Rules (JSON)</Label>
      <textarea
        id="icp-rules"
        {...errorProps("icp-rules", error)}
        className="block h-64 w-full rounded-md border border-border-strong p-2 font-mono text-sm"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <FormError fieldId="icp-rules" message={error} />
      <Button variant="primary" onClick={() => void save()} data-mutates="true">
        Save draft
      </Button>
      <Button onClick={onCancel}>Cancel</Button>
    </section>
  );
}
