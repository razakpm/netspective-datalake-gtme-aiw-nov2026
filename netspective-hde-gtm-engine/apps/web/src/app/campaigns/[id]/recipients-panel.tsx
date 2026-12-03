"use client";
import { REASON_TEXT, type Recipient } from "../../../lib/campaigns-api.js";

// Recipients (feature 009 US4, US5): why this person, offer and now, what would change it, and the
// evidence; the excluded list with each rule and the date of the fact.
const PARTS = [
  ["person", "Why this person"],
  ["offer", "Why this offer"],
  ["now", "Why now"],
  ["wouldChange", "What would change it"],
] as const;

export function RecipientsPanel({ recipients }: { recipients: Recipient[] }) {
  const included = recipients.filter((r) => r.state !== "excluded");
  const excluded = recipients.filter((r) => r.state === "excluded");
  return (
    <section aria-label="Recipients">
      <h2>Recipients</h2>
      {included.length === 0 ? <p>No recipients yet.</p> : null}
      <ul>
        {included.map((r) => (
          <li key={r.id}>
            <strong>{r.displayName ?? r.contactId}</strong> · {r.state}
            {r.usesUncertainHypothesis ? <em> · rests on an uncertain hypothesis</em> : null}
            <dl>
              {PARTS.map(([key, label]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>
                    {r.rationale[key].text}
                    {r.rationale[key].evidenceRefs.length ? (
                      <span> (evidence: {r.rationale[key].evidenceRefs.join(", ")})</span>
                    ) : null}
                    {r.rationale[key].contradictingRefs.length ? (
                      <span> (contradicting: {r.rationale[key].contradictingRefs.join(", ")})</span>
                    ) : null}
                  </dd>
                </div>
              ))}
            </dl>
            {r.lastSendCheck && !r.lastSendCheck.eligible ? (
              <p>
                Skipped at send:{" "}
                {r.lastSendCheck.reasons.map((x) => REASON_TEXT[x] ?? x).join(", ")}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <h3>Excluded</h3>
      {excluded.length === 0 ? <p>No one excluded.</p> : null}
      <ul aria-label="Excluded recipients">
        {excluded.map((r) => (
          <li key={r.id}>
            {r.displayName ?? r.contactId}:{" "}
            {r.eligibility.checks
              .filter((c) => c.result === "fail")
              .map(
                (c) =>
                  `${REASON_TEXT[c.rule] ?? c.rule}${c.recordedOn ? ` (since ${c.recordedOn})` : ""}`,
              )
              .join("; ")}{" "}
            · rules {r.eligibility.ruleVersion}
          </li>
        ))}
      </ul>
    </section>
  );
}
