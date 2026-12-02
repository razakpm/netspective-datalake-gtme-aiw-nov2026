import { normaliseForQuote } from "../research/verify.js";
import type { FactRow, FactStatus } from "./dimensions.js";

// The deterministic verifier for the assistant's draft (feature 008, spec FR-016 to FR-018, research R-07).
// Pure: the model is never asked to check itself. A proposed person who is in neither the evidence nor the
// notes rejects the whole draft; an unsupported proposal, a quote that is not in the notes, and an evidence
// id the account does not have are dropped; the wording of a confirmed fact comes from the stored fact. A
// `qualified` verdict while the rules say not sales-qualified is kept as advice and marked as a conflict.

export interface AssessmentDraftFact {
  dimension: string;
  status: "hypothesised" | "unknown";
  value?: { name?: string; role?: string; category?: string; text?: string } | undefined;
  evidenceIds: string[];
  contradictoryEvidenceIds: string[];
  noteQuotes: string[];
  basis: string;
}
export interface AssessmentDraftInference {
  statement: string;
  evidenceIds: string[];
  contradictoryEvidenceIds: string[];
  basis: string;
}
export interface AssessmentDraft {
  verdict: "qualified" | "not_qualified" | "defer";
  proposedFacts: AssessmentDraftFact[];
  confirmedFactIds: string[];
  inferences: AssessmentDraftInference[];
  unknowns: string[];
}
export interface AssessmentVerifyContext {
  /** The account's evidence records, with their text. */
  evidence: { id: string; text: string }[];
  /** The pasted notes, held in memory only. */
  notes: string;
  /** The stored facts of the qualification. */
  facts: { id: string; dimension: FactRow; status: FactStatus }[];
  /** The latest evaluation says sales-qualified. */
  sqlMet: boolean;
}
export type AssessmentVerifyResult =
  | { ok: true; value: AssessmentDraft; dropped: number; ruleConflict: boolean }
  | { ok: false; codes: string[] };

const PERSON_DIMENSIONS = ["owner", "champion", "economic_buyer"];

export function verifyAssessment(
  draft: AssessmentDraft,
  context: AssessmentVerifyContext,
): AssessmentVerifyResult {
  const haystack = normaliseForQuote(
    [context.notes, ...context.evidence.map((e) => e.text)].join("\n"),
  );
  const notes = normaliseForQuote(context.notes);
  const known = new Set(context.evidence.map((e) => e.id));

  for (const fact of draft.proposedFacts) {
    if (!PERSON_DIMENSIONS.includes(fact.dimension)) continue;
    const name = fact.value?.name;
    if (name !== undefined && !haystack.includes(normaliseForQuote(name))) {
      return { ok: false, codes: ["person_not_in_evidence"] };
    }
  }

  let dropped = 0;
  const proposedFacts: AssessmentDraftFact[] = [];
  for (const fact of draft.proposedFacts) {
    const evidenceIds = fact.evidenceIds.filter((id) => known.has(id));
    const noteQuotes = fact.noteQuotes.filter((q) => {
      const n = normaliseForQuote(q);
      return n.length > 0 && notes.includes(n);
    });
    dropped +=
      fact.evidenceIds.length - evidenceIds.length + (fact.noteQuotes.length - noteQuotes.length);
    if (evidenceIds.length === 0 && noteQuotes.length === 0) {
      dropped += 1;
      continue;
    }
    proposedFacts.push({
      ...fact,
      evidenceIds,
      noteQuotes,
      contradictoryEvidenceIds: fact.contradictoryEvidenceIds.filter((id) => known.has(id)),
    });
  }
  const inferences: AssessmentDraftInference[] = [];
  for (const inference of draft.inferences) {
    const evidenceIds = inference.evidenceIds.filter((id) => known.has(id));
    dropped += inference.evidenceIds.length - evidenceIds.length;
    if (evidenceIds.length === 0) {
      dropped += 1;
      continue;
    }
    inferences.push({
      ...inference,
      evidenceIds,
      contradictoryEvidenceIds: inference.contradictoryEvidenceIds.filter((id) => known.has(id)),
    });
  }
  const confirmed = new Set(context.facts.filter((f) => f.status === "confirmed").map((f) => f.id));
  const confirmedFactIds = draft.confirmedFactIds.filter((id) => confirmed.has(id));
  dropped += draft.confirmedFactIds.length - confirmedFactIds.length;

  return {
    ok: true,
    value: { ...draft, proposedFacts, inferences, confirmedFactIds },
    dropped,
    ruleConflict: draft.verdict === "qualified" && !context.sqlMet,
  };
}
