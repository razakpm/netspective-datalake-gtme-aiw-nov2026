"use client";
import { useCallback, useEffect, useState } from "react";
import { FormError, errorProps } from "../../components/shell/FormError.js";
import { MutatingAction } from "../../components/shell/MutatingAction.js";
import { PageShell } from "../../components/shell/PageShell.js";
import { Button } from "../../components/ui/button.js";
import { Input } from "../../components/ui/input.js";
import { Label } from "../../components/ui/label.js";
import { describeCatalogueError } from "../../lib/catalogue-http.js";
import {
  browserReviewApi,
  differingFields,
  type ReviewApi,
  type ReviewItem,
  type ReviewSubject,
} from "../../lib/review-api.js";

// The review queue (feature 002 FR-004 to FR-006, FR-015, task T099, SC-012): open merge candidates with both
// accounts side by side, and contact conflicts with the proposed values. Nothing merges automatically; every
// decision needs a reason and is audited by the API.
const words = (s: string) => s.replaceAll("_", " ");
const FIELD_LABEL = {
  org_type: "Organisation type",
  geography: "Geography",
  staffed_bed_count: "Staffed beds",
};

export function ReviewQueue({
  permissions,
  api = browserReviewApi,
}: {
  permissions: readonly string[];
  api?: ReviewApi;
}) {
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [selected, setSelected] = useState<ReviewItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | undefined>();
  const load = useCallback(() => {
    let current = true;
    api
      .open()
      .then((r) => current && (setItems(r.items), setError(null)))
      .catch((e: unknown) => current && setError(describeCatalogueError(e)));
    return () => {
      current = false;
    };
  }, [api]);
  useEffect(() => load(), [load]);

  async function open(item: ReviewItem) {
    try {
      setSelected(await api.item(item.id));
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  }

  return (
    <PageShell
      title="Review queue"
      purpose="Possible duplicate organisations and contact changes waiting for a person to decide."
    >
      {message ? <p role="status">{message}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {items === null && !error ? <p role="status">Loading the review queue</p> : null}
      {items?.length === 0 ? <p>Nothing is waiting for review.</p> : null}
      {items && items.length > 0 ? (
        <table>
          <caption className="text-left font-semibold">Open items</caption>
          <thead>
            <tr>
              <th scope="col">Kind</th>
              <th scope="col">Why</th>
              <th scope="col">Proposed</th>
              <th scope="col">Open</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td>{i.kind === "merge_candidate" ? "Possible duplicate" : "Contact change"}</td>
                <td>{i.reasonCodes.map(words).join(", ")}</td>
                <td>{i.proposedAt.slice(0, 10)}</td>
                <td>
                  <button type="button" className="underline" onClick={() => void open(i)}>
                    Review
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {selected ? (
        <Decide
          item={selected}
          permissions={permissions}
          api={api}
          onDone={(m) => {
            setSelected(null);
            setMessage(m);
            load();
          }}
          onCancel={() => setSelected(null)}
        />
      ) : null}
    </PageShell>
  );
}

function SubjectCard({ title, s }: { title: string; s: ReviewSubject }) {
  return (
    <div className="flex-1 rounded border border-border p-3">
      <h3 className="font-semibold">{title}</h3>
      <dl>
        <dt>Name</dt>
        <dd>{s.name ?? s.id}</dd>
        <dt>Type</dt>
        <dd>{s.orgType ? words(s.orgType) : "not recorded"}</dd>
        <dt>Geography</dt>
        <dd>{s.geography ?? "not recorded"}</dd>
        <dt>Staffed beds</dt>
        <dd>{s.staffedBedCount ?? "not recorded"}</dd>
        <dt>Domains</dt>
        <dd>{(s.domains ?? []).map((d) => d.domain).join(", ") || "none"}</dd>
        <dt>Other names</dt>
        <dd>{(s.aliases ?? []).map((a) => a.alias).join(", ") || "none"}</dd>
      </dl>
    </div>
  );
}

function Decide({
  item,
  permissions,
  api,
  onDone,
  onCancel,
}: {
  item: ReviewItem;
  permissions: readonly string[];
  api: ReviewApi;
  onDone: (m: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const [survivor, setSurvivor] = useState<"a" | "b">("a");
  const [choices, setChoices] = useState<Record<string, "a" | "b">>({});
  const [error, setError] = useState<string | undefined>();
  const merge = item.kind === "merge_candidate" && item.subjectB !== null;
  const differing = merge && item.subjectB ? differingFields(item.subjectA, item.subjectB) : [];

  async function decide(decision: "merge" | "accept" | "reject") {
    if (reason.trim().length < 3) return setError("Give a reason of at least 3 characters.");
    try {
      if (decision === "merge" && item.subjectB) {
        const fieldChoices = Object.fromEntries(differing.map((f) => [f, choices[f] ?? survivor]));
        await api.decide(item.id, "merge", reason.trim(), {
          survivorId: survivor === "a" ? item.subjectA.id : item.subjectB.id,
          fieldChoices,
        });
      } else {
        await api.decide(item.id, decision, reason.trim());
      }
      onDone(decision === "reject" ? "Rejected and remembered." : "Decision recorded.");
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  }

  return (
    <section aria-label="Decide" className="mt-3 rounded border border-border p-3">
      <h2 className="font-semibold">
        {merge ? "Possible duplicate organisations" : "Contact change"}
      </h2>
      {merge && item.subjectB ? (
        <>
          <div className="flex gap-3">
            <SubjectCard title="Account A" s={item.subjectA} />
            <SubjectCard title="Account B" s={item.subjectB} />
          </div>
          <fieldset>
            <legend>Which account survives</legend>
            {(["a", "b"] as const).map((k) => (
              <label key={k} className="mr-3">
                <input
                  type="radio"
                  name="survivor"
                  checked={survivor === k}
                  onChange={() => setSurvivor(k)}
                />{" "}
                Account {k.toUpperCase()}
              </label>
            ))}
          </fieldset>
          {differing.map((f) => (
            <fieldset key={f}>
              <legend>{FIELD_LABEL[f]}: keep which value</legend>
              {(["a", "b"] as const).map((k) => (
                <label key={k} className="mr-3">
                  <input
                    type="radio"
                    name={`choice-${f}`}
                    checked={(choices[f] ?? survivor) === k}
                    onChange={() => setChoices({ ...choices, [f]: k })}
                  />{" "}
                  Account {k.toUpperCase()}
                </label>
              ))}
            </fieldset>
          ))}
          <p className="text-sm text-text-muted">
            A merge keeps every name, domain, contact and note from both accounts.
          </p>
        </>
      ) : (
        <dl>
          <dt>Proposed title</dt>
          <dd>{item.proposedValues?.title ?? "none"}</dd>
          <dt>Proposed department</dt>
          <dd>{item.proposedValues?.department ?? "none"}</dd>
          <dt>Why</dt>
          <dd>{item.reasonCodes.map(words).join(", ")}</dd>
        </dl>
      )}
      <Label htmlFor="review-reason">Reason</Label>
      <Input
        id="review-reason"
        {...errorProps("review-reason", error)}
        value={reason}
        maxLength={500}
        onChange={(e) => setReason(e.target.value)}
      />
      <FormError fieldId="review-reason" message={error} />
      <MutatingAction permission="review.decide" permissions={permissions}>
        <Button
          variant="primary"
          onClick={() => void decide(merge ? "merge" : "accept")}
          data-mutates="true"
        >
          {merge ? "Merge" : "Accept change"}
        </Button>
      </MutatingAction>
      <MutatingAction permission="review.decide" permissions={permissions}>
        <Button onClick={() => void decide("reject")} data-mutates="true">
          Reject
        </Button>
      </MutatingAction>
      <Button onClick={onCancel}>Close</Button>
    </section>
  );
}
