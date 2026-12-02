import { qualificationTextProblems } from "./wording.js";
import {
  QUALIFICATION_OUTCOMES,
  REASON_KEYS,
  type QualificationOutcomeKind,
  type ReasonKey,
} from "./dimensions.js";

// The outcome of a qualification (feature 008, spec FR-025, FR-026). Pure. `qualified` is possible only
// while the rules say sales-qualified; not qualified and defer each need a reason from the fixed list;
// other needs notes; a later entry needs a reason for the change.

export interface OutcomeInput {
  outcome: string;
  reasonKey?: string | undefined;
  notes?: string | undefined;
  revisitOn?: string | undefined;
  changeReason?: string | undefined;
}
export interface OutcomeContext {
  /** The latest stored evaluation says sales-qualified. */
  sqlMet: boolean;
  /** How many outcomes were recorded before this one. */
  priorOutcomes: number;
  /** Today as yyyy-mm-dd in the business time zone. */
  today: string;
}
export type OutcomeResult =
  | {
      ok: true;
      value: {
        outcome: QualificationOutcomeKind;
        reasonKey: ReasonKey | null;
        notes: string | null;
        revisitOn: string | null;
        changeReason: string | null;
      };
    }
  | { ok: false; codes: string[] };

export function validateOutcome(input: OutcomeInput, context: OutcomeContext): OutcomeResult {
  const codes: string[] = [];
  if (!(QUALIFICATION_OUTCOMES as readonly string[]).includes(input.outcome)) {
    return { ok: false, codes: ["outcome_invalid"] };
  }
  const outcome = input.outcome as QualificationOutcomeKind;
  const notes = input.notes?.trim() || undefined;
  const changeReason = input.changeReason?.trim() || undefined;

  if (outcome === "qualified") {
    if (!context.sqlMet) codes.push("not_sales_qualified");
    if (input.reasonKey !== undefined) codes.push("reason_not_allowed");
  } else if (input.reasonKey === undefined) {
    codes.push("reason_required");
  } else if (!(REASON_KEYS as readonly string[]).includes(input.reasonKey)) {
    codes.push("reason_unknown");
  } else if (input.reasonKey === "other" && (notes?.length ?? 0) < 3) {
    codes.push("notes_required");
  }
  if (notes !== undefined) codes.push(...qualificationTextProblems([notes]));
  if (input.revisitOn !== undefined) {
    if (outcome !== "defer") codes.push("revisit_not_allowed");
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(input.revisitOn) || input.revisitOn <= context.today) {
      codes.push("revisit_date_invalid");
    }
  }
  if (context.priorOutcomes > 0 && (changeReason?.length ?? 0) < 3) {
    codes.push("change_reason_required");
  }
  if (changeReason !== undefined) codes.push(...qualificationTextProblems([changeReason]));
  if (codes.length > 0) return { ok: false, codes: [...new Set(codes)] };
  return {
    ok: true,
    value: {
      outcome,
      reasonKey: (input.reasonKey as ReasonKey | undefined) ?? null,
      notes: notes ?? null,
      revisitOn: input.revisitOn ?? null,
      changeReason: changeReason ?? null,
    },
  };
}

/** A latest outcome of not qualified or defer stops a scope request; none yet, or qualified, does not. */
export const blocksScope = (outcome: QualificationOutcomeKind | null): boolean =>
  outcome === "not_qualified" || outcome === "defer";
