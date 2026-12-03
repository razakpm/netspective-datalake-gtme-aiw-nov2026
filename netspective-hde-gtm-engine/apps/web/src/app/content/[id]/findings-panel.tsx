"use client";
import type { Finding } from "../../../lib/content-api.js";

// The deterministic findings (feature 009 US2, US3): each with its statement and the suggested removal or
// neutral alternative. The checker decides; nothing here is a model's opinion.
export function FindingsPanel({ findings }: { findings: Finding[] }) {
  if (findings.length === 0) return <p>No findings: the checks passed.</p>;
  return (
    <section aria-label="Findings">
      <h3>Findings</h3>
      <ul>
        {findings.map((f, i) => (
          <li key={`${f.code}-${f.statementId ?? "none"}-${i}`}>
            <strong>{f.severity === "blocking" ? "Blocking" : "Advice"}</strong>:{" "}
            {f.message ?? f.code}
            {f.statementId ? <span> (statement {f.statementId})</span> : null}
            {f.suggestion ? <div>Suggestion: {f.suggestion}</div> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
