import type { Tx } from "@gtm/db";
import {
  evaluateQualification,
  type ConditionResult,
  type EvalFacts,
  type FactValue,
  type QualificationEvaluationResult,
  type RuleContent,
  type RuleVersion,
} from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { nowOf, type CatalogueActor } from "../../platform/catalogue.js";
import { emitQualificationUpdated } from "./events.js";
import {
  evidenceFacts,
  evidenceIdsOfVersion,
  getEvaluation,
  getRule,
  insertEvaluation,
  latestApprovedRule,
  latestEvaluation,
  listFactHeads,
  listFactVersions,
  listOutcomes,
  type EvaluationRow,
  type QualificationRow,
  type RuleRow,
} from "./repository.js";

// Stored evaluations (feature 008, spec FR-012 to FR-015, research R-06). Every fact change appends an
// evaluation in the same transaction; the latest row is the current result. A read appends a fresh one only
// when a newer approved rule version exists. Nothing recomputes silently anywhere else.

const ruleVersion = (row: RuleRow): RuleVersion => ({
  versionNo: row.versionNo,
  content: JSON.parse(row.contentJson) as RuleContent,
});

export interface EvaluationDto {
  id: string;
  ruleVersionNo: number;
  sqlMet: boolean;
  never: boolean;
  neverReason: string | null;
  conditions: ConditionResult[];
  evaluatedAt: string;
}

/** The facts the rules read, from the stored heads and their current versions. */
export function factsForRules(
  tx: Tx,
  qualificationId: string,
): { facts: EvalFacts; read: { dimension: string; versionNo: number }[] } {
  const facts: EvalFacts = {};
  const read: { dimension: string; versionNo: number }[] = [];
  for (const head of listFactHeads(tx, qualificationId)) {
    const version = listFactVersions(tx, head.id).find(
      (v) => v.versionNo === head.currentVersionNo,
    );
    if (!version) continue;
    const buyerStatement = evidenceFacts(tx, evidenceIdsOfVersion(tx, version.id)).some(
      (e) => e.buyerStatement,
    );
    facts[head.dimension] = {
      status: version.status,
      value: version.valueJson ? (JSON.parse(version.valueJson) as FactValue) : null,
      source: version.source,
      versionNo: version.versionNo,
      buyerStatement,
    };
    read.push({ dimension: head.dimension, versionNo: version.versionNo });
  }
  return { facts, read };
}

export function evaluationDto(tx: Tx, row: EvaluationRow): EvaluationDto {
  const rule = getRule(tx, row.ruleId);
  const never = rule
    ? evaluateQualification(row.offerKey, {}, ruleVersion(rule))
    : ({ never: false, neverReason: null } as Pick<
        QualificationEvaluationResult,
        "never" | "neverReason"
      >);
  return {
    id: row.id,
    ruleVersionNo: row.ruleVersionNo,
    sqlMet: row.sqlMet,
    never: never.never,
    neverReason: never.neverReason,
    conditions: JSON.parse(row.conditionsJson) as ConditionResult[],
    evaluatedAt: row.evaluatedAt,
  };
}

export class EvaluationService {
  /** Append an evaluation of the stored facts under the rule version in force. */
  append(
    tx: Tx,
    q: QualificationRow,
    trigger: EvaluationRow["trigger"],
    evaluatedBy: string | null,
    at: string,
  ): EvaluationRow {
    const rule = latestApprovedRule(tx);
    const { facts, read } = factsForRules(tx, q.id);
    const result = evaluateQualification(q.offerId, facts, ruleVersion(rule));
    const row: EvaluationRow = {
      id: uuidv7(),
      qualificationId: q.id,
      ruleId: rule.id,
      ruleVersionNo: rule.versionNo,
      offerKey: q.offerId,
      sqlMet: result.sqlMet,
      conditionsJson: JSON.stringify(result.conditions),
      factsReadJson: JSON.stringify(read),
      trigger,
      evaluatedBy,
      evaluatedAt: at,
    };
    insertEvaluation(tx, row);
    return row;
  }

  /** The stored current result; a newer approved rule version first appends a fresh evaluation. */
  current(tx: Tx, q: QualificationRow, evaluatedBy: string | null, at: string): EvaluationRow {
    const latest = latestEvaluation(tx, q.id);
    if (latest && latest.ruleVersionNo >= latestApprovedRule(tx).versionNo) return latest;
    return this.append(tx, q, latest ? "rule_change" : "read", evaluatedBy, at);
  }

  get(tx: Tx, id: string): EvaluationRow | undefined {
    return getEvaluation(tx, id);
  }

  /** Called inside the transaction of every fact change: store the result and announce it. */
  afterFactChange(tx: Tx, actor: CatalogueActor, q: QualificationRow): EvaluationRow {
    const at = nowOf(actor).toISOString();
    const row = this.append(tx, q, "fact_change", actor.userId, at);
    const outcomes = listOutcomes(tx, q.id);
    emitQualificationUpdated(tx, actor, {
      qualificationId: q.id,
      offerId: q.offerId,
      sqlMet: row.sqlMet,
      outcome: outcomes.at(-1)?.outcome ?? null,
      ruleVersionNo: row.ruleVersionNo,
    });
    return row;
  }
}
