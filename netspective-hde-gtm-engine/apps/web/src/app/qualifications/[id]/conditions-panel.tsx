"use client";
import { HypothesisLabel } from "../../../components/evidence/hypothesis-label.js";
import { CONDITION_TEXT, WHY_TEXT, type Qualification } from "../../../lib/qualification-api.js";

// The condition checklist (feature 008, spec FR-013): each condition met or unmet with the plain reason and
// what would meet it, the rule version (a hypothesis) and, for an offer with no rule, why it never qualifies.
// The result comes from plain rules; no model takes part.

export function ConditionsPanel({ qualification }: { qualification: Qualification }) {
  const e = qualification.evaluation;
  return (
    <section aria-label="Sales-qualified conditions">
      <h2>
        {e.never
          ? "Never sales-qualified"
          : e.sqlMet
            ? "Sales-qualified"
            : "Not sales-qualified yet"}
      </h2>
      {e.never ? <p>{e.neverReason}</p> : null}
      <ul>
        {e.conditions.map((c) => (
          <li key={c.key}>
            <strong>{c.met ? "Met" : "Unmet"}</strong> · {CONDITION_TEXT[c.key] ?? c.key}
            {!c.met ? <p>{WHY_TEXT[c.why]}</p> : null}
            {c.wouldMeet ? <p>What would meet it: {c.wouldMeet}</p> : null}
          </li>
        ))}
      </ul>
      <p>
        Rule version {e.ruleVersionNo}{" "}
        <HypothesisLabel status="hypothesis" source="Qualification rule set" /> (changed only by a
        proposal that someone else approves). The rules decide; a draft or an opinion cannot change
        this result.
      </p>
    </section>
  );
}
