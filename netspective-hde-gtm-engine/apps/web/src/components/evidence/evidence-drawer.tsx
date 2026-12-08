"use client";
import { useEffect, useState } from "react";
import { evidenceLabel, weakestStatus } from "../../lib/evidence-status.js";
import {
  browserGet,
  resolveEvidence,
  type EvidenceRef,
  type Get,
  type ResolvedEvidence,
} from "../../lib/evidence-resolvers.js";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog.js";
import { Button } from "../ui/button.js";
import { EvidenceBadge } from "./evidence-badge.js";

// The drill-down (feature 013, FR-008): from a badge to the records behind a value. It resolves each reference
// through the existing reads, shows supporting and contradicting evidence apart, and states the weakest status
// among them, so a value cannot look stronger than its weakest support.

function RecordLine({ r }: { r: ResolvedEvidence }) {
  if (r.state === "unavailable") return <li>{r.title}: no longer available</li>;
  if (r.state === "error") return <li>{r.title}: could not load</li>;
  if (r.state === "no_resolver") return <li>{r.title}: details not available here</li>;
  const parts = [r.source, r.date].filter(Boolean).join(", ");
  return (
    <li className="space-y-1">
      <div>
        {r.href ? (
          <a className="text-link underline" href={r.href}>
            {r.title}
          </a>
        ) : (
          r.title
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-text-muted">
        {r.status ? <EvidenceBadge status={r.status} /> : null}
        {parts ? <span>{parts}</span> : null}
      </div>
    </li>
  );
}

export function EvidenceDrawer({
  status,
  display,
  valueLabel,
  refs,
  permissions,
  get = browserGet,
}: {
  status?: string | null;
  display?: Parameters<typeof EvidenceBadge>[0]["display"];
  valueLabel: string;
  refs: EvidenceRef[];
  permissions: readonly string[];
  get?: Get;
}) {
  const [open, setOpen] = useState(false);
  const [resolved, setResolved] = useState<ResolvedEvidence[] | null>(null);
  useEffect(() => {
    if (!open || refs.length === 0) return;
    let current = true;
    Promise.all(refs.map((r) => resolveEvidence(r, get, permissions))).then(
      (r) => current && setResolved(r),
    );
    return () => {
      current = false;
    };
    // Resolve when the drawer opens; the reference list is stable while it is open.
  }, [open]);

  const supporting = (resolved ?? []).filter((r) => r.ref.role !== "contradicting");
  const contradicting = (resolved ?? []).filter((r) => r.ref.role === "contradicting");
  const weakest = weakestStatus(
    (resolved ?? [])
      .filter((r) => r.state === "resolved")
      .map((r) => (r.ref.role === "contradicting" ? "contradictory" : r.status)),
  );
  const weak = resolved && resolved.some((r) => r.state === "resolved") ? weakest : null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <EvidenceBadge status={status} {...(display ? { display } : {})} />
      </DialogTrigger>
      <DialogContent>
        <DialogTitle className="text-lg font-semibold">Evidence for {valueLabel}</DialogTitle>
        <DialogDescription className="text-sm text-text-muted">
          Status of this value: {(display ?? evidenceLabel(status)).label}
        </DialogDescription>
        {refs.length === 0 ? <p className="mt-3">No evidence is recorded for this value.</p> : null}
        {refs.length > 0 && resolved === null ? (
          <p className="mt-3" role="status">
            Loading evidence
          </p>
        ) : null}
        {resolved !== null ? (
          <div className="mt-3 space-y-4 text-sm">
            {weak ? (
              <p>
                Weakest evidence: {weak.label}
                {weak.qualifier ? `, ${weak.qualifier}` : ""}
              </p>
            ) : null}
            <section role="group" aria-label="Supporting evidence">
              <h3 className="font-semibold">Supporting evidence</h3>
              {supporting.length === 0 ? (
                <p>None recorded.</p>
              ) : (
                <ul className="space-y-2">
                  {supporting.map((r) => (
                    <RecordLine key={r.ref.kind + r.ref.id} r={r} />
                  ))}
                </ul>
              )}
            </section>
            <section role="group" aria-label="Contradicting evidence">
              <h3 className="font-semibold">Contradicting evidence</h3>
              {contradicting.length === 0 ? (
                <p>None recorded.</p>
              ) : (
                <ul className="space-y-2">
                  {contradicting.map((r) => (
                    <RecordLine key={r.ref.kind + r.ref.id} r={r} />
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}
        <div className="mt-4">
          <DialogClose asChild>
            <Button>Close</Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
