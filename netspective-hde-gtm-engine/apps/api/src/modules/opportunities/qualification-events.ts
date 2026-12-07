import type { Tx } from "@gtm/db";
import { v7 as uuidv7 } from "uuid";
import {
  evaluationsOf,
  factVersions,
  outcomesOf,
  qualificationSource,
} from "../qualification/index.js";
import type { OpportunityRow } from "./pipeline-store.js";

// Qualification events (feature 012, FR-021, research R-05): each change to the qualification behind an opportunity is
// added to its history, with the item, the old and new status and the source record. One row per source event
// (unique), read from the qualification module's fact versions as they stood when the event happened.

type Payload = Record<string, unknown>;
const str = (p: Payload, k: string): string | null =>
  typeof p[k] === "string" ? (p[k] as string) : null;

const FACT_ITEMS: Record<string, string> = {
  "problem.validated": "problem",
  "economic_buyer.identified": "economic_buyer",
  "funding_path.confirmed": "funding_path",
};

export const QUALIFICATION_EVENT_TYPES: readonly string[] = [
  ...Object.keys(FACT_ITEMS),
  "qualification.updated",
  "scoping_call.recorded",
];

interface Change {
  item: string;
  oldStatus: string | null;
  newStatus: string;
  sourceKind: string;
  sourceId: string;
}

function change(tx: Tx, type: string, p: Payload, occurredAt: string): Change | null {
  const qualificationId = str(p, "qualification_id");
  if (!qualificationId) return null;
  if (type === "scoping_call.recorded") {
    return {
      item: "scoping_call",
      oldStatus: null,
      newStatus: "recorded",
      sourceKind: "scoping_call",
      sourceId: str(p, "scoping_call_id") ?? qualificationId,
    };
  }
  const fact = FACT_ITEMS[type];
  if (fact) {
    // The version in force when the event happened, and the one before it.
    const versions = factVersions(tx, qualificationId).filter(
      (v) => v.dimension === fact && v.recordedAt <= occurredAt,
    );
    const last = versions.at(-1);
    if (!last) return null;
    return {
      item: fact,
      oldStatus: versions.at(-2)?.status ?? null,
      newStatus: last.status,
      sourceKind: "qualification",
      sourceId: qualificationId,
    };
  }
  if (type === "qualification.updated") {
    const outcome = str(p, "outcome");
    if (outcome) {
      const outcomes = outcomesOf(tx, qualificationId).filter((o) => o.recordedAt <= occurredAt);
      return {
        item: "outcome",
        oldStatus: outcomes.at(-2)?.outcome ?? null,
        newStatus: outcome,
        sourceKind: "qualification",
        sourceId: qualificationId,
      };
    }
    const evaluations = evaluationsOf(tx, qualificationId).filter(
      (e) => e.evaluatedAt <= occurredAt,
    );
    const label = (met: boolean) => (met ? "met" : "not_met");
    return {
      item: "sql_result",
      oldStatus: evaluations.length > 1 ? label(evaluations.at(-2)!.sqlMet) : null,
      newStatus: p["sql_met"] === true ? "met" : label(evaluations.at(-1)?.sqlMet ?? false),
      sourceKind: "qualification",
      sourceId: qualificationId,
    };
  }
  return null;
}

/** Write the qualification event for a source event onto the account's open opportunity (idempotent on replay). */
export function recordQualificationEvent(
  tx: Tx,
  e: { id: string; type: string; occurredAt: string; payload: Payload },
  opportunity: OpportunityRow | null,
): void {
  if (!opportunity || !QUALIFICATION_EVENT_TYPES.includes(e.type)) return;
  const qualificationId = str(e.payload, "qualification_id");
  if (
    qualificationId &&
    qualificationSource(tx, qualificationId)?.accountId !== opportunity.accountId
  )
    return;
  const c = change(tx, e.type, e.payload, e.occurredAt);
  if (!c) return;
  tx.prepare(
    `INSERT OR IGNORE INTO qualification_event (id, opportunity_id, qualification_id, item, old_status, new_status,
       source_kind, source_id, source_event_id, occurred_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    uuidv7(),
    opportunity.id,
    qualificationId,
    c.item,
    c.oldStatus,
    c.newStatus,
    c.sourceKind,
    c.sourceId,
    e.id,
    e.occurredAt,
  );
}
