import type { Tx } from "@gtm/db";
import type { ConditionResult } from "@gtm/domain";
import {
  getQualification,
  latestEvaluation as latestEvaluationRow,
  listOutcomes,
  type QualificationRow,
} from "./repository.js";

// Read-only views of a qualification for the opportunities module (feature 008, research R-01). The flow is
// one way: opportunities reads qualification, never the reverse. No permission check: the caller checks.

export type QualificationRecord = QualificationRow;
export const qualificationRecord = (tx: Tx, id: string): QualificationRecord | undefined =>
  getQualification(tx, id);

export interface LatestEvaluation {
  id: string;
  sqlMet: boolean;
  ruleVersionNo: number;
  conditions: ConditionResult[];
}
export function latestEvaluation(tx: Tx, qualificationId: string): LatestEvaluation | undefined {
  const row = latestEvaluationRow(tx, qualificationId);
  return row
    ? {
        id: row.id,
        sqlMet: row.sqlMet,
        ruleVersionNo: row.ruleVersionNo,
        conditions: JSON.parse(row.conditionsJson) as ConditionResult[],
      }
    : undefined;
}

/** The latest recorded outcome, or null when none has been recorded yet. */
export function currentOutcome(
  tx: Tx,
  qualificationId: string,
): "qualified" | "not_qualified" | "defer" | null {
  return listOutcomes(tx, qualificationId).at(-1)?.outcome ?? null;
}
