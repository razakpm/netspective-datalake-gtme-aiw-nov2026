import type { SqliteDatabase, Tx } from "@gtm/db";
import { STAGES, toCsv, type Stage } from "@gtm/domain";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import { audited, holds, type CatalogueActor } from "../../platform/catalogue.js";
import { getAccount } from "../accounts/index.js";
import { currentFit } from "../icp/index.js";
import { notFound, requireHuman } from "./pipeline-actor.js";
import {
  getOpportunity,
  latestValue,
  listFeedback,
  listHistory,
  listOutcomes,
  listQualificationEvents,
  type FeedbackRow,
  type HistoryRow,
  type OpportunityRow,
  type OutcomeRow,
  type QualificationEventRow,
  type ValueRow,
} from "./pipeline-store.js";

// Reads of the pipeline (feature 012; contract pipeline.openapi.yaml): the list, the detail, and the small public
// reads `analytics` and the web app use. The commercial value is returned only to callers who hold
// `opportunities.value.read` and is removed from every response and export for everyone else (R-04).

export interface ValueDto {
  id: string;
  amountMinor: number;
  currency: string;
  evidence: { kind: string; id: string };
  note: string | null;
  recordedBy: string;
  recordedAt: string;
}
export interface OpportunityDto {
  id: string;
  accountId: string;
  accountName: string;
  stage: Stage;
  state: "open" | "closed";
  offerKey: string | null;
  paidTypeKey: string | null;
  ownerUserId: string | null;
  previousId: string | null;
  flags: string[];
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  /** Present (a value or null) only for callers with `opportunities.value.read`. */
  value?: ValueDto | null;
}
export interface OutcomeDto {
  id: string;
  opportunityId: string;
  result: OutcomeRow["result"];
  reasonCode: string;
  notes: string | null;
  offerKey: string | null;
  paidTypeKey: string | null;
  hypotheses: OutcomeRow["hypotheses"];
  revisitOn: string | null;
  correctsId: string | null;
  correctionReason: string | null;
  recordedBy: string;
  recordedAt: string;
}
export interface FeedbackDto {
  id: string;
  subjectKind: string;
  subjectId: string;
  source: string;
  summary: string;
  evidenceRefs: { kind: string; id: string }[];
  evidenceStatus: FeedbackRow["evidenceStatus"];
  recordedBy: string;
  recordedAt: string;
}
export interface HistoryDto {
  id: string;
  fromStage: Stage | null;
  toStage: Stage;
  mode: HistoryRow["mode"];
  actorType: HistoryRow["actorType"];
  actorId: string | null;
  reasonCode: string | null;
  notes: string | null;
  sourceEventId: string | null;
  occurredAt: string;
}
export interface OpportunityDetailDto extends OpportunityDto {
  history: HistoryDto[];
  qualificationEvents: QualificationEventRow[];
  outcomes: OutcomeDto[];
  feedback: FeedbackDto[];
}

export const valueDto = (v: ValueRow): ValueDto => ({
  id: v.id,
  amountMinor: v.amountMinor,
  currency: v.currency,
  evidence: { kind: v.evidenceKind, id: v.evidenceId },
  note: v.note,
  recordedBy: v.recordedBy,
  recordedAt: v.recordedAt,
});

export function opportunityDto(tx: Tx, o: OpportunityRow, seeValue: boolean): OpportunityDto {
  const v = seeValue ? latestValue(tx, o.id) : undefined;
  return {
    id: o.id,
    accountId: o.accountId,
    accountName: getAccount(tx, o.accountId)?.name ?? "",
    stage: o.stage,
    state: o.state,
    offerKey: o.offerKey,
    paidTypeKey: o.paidTypeKey,
    ownerUserId: o.ownerUserId,
    previousId: o.previousId,
    flags: o.flags,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    closedAt: o.closedAt,
    ...(seeValue ? { value: v ? valueDto(v) : null } : {}),
  };
}

export const outcomeDto = (o: OutcomeRow): OutcomeDto => ({ ...o });
export const feedbackDto = (f: FeedbackRow): FeedbackDto => ({
  id: f.id,
  subjectKind: f.subjectKind,
  subjectId: f.subjectId,
  source: f.source,
  summary: f.summary,
  evidenceRefs: f.evidenceRefs,
  evidenceStatus: f.evidenceStatus,
  recordedBy: f.recordedBy,
  recordedAt: f.recordedAt,
});

/** The detail of one opportunity, for the caller's value right. Throws a 404 refusal when it does not exist. */
export function detailIn(tx: Tx, id: string, seeValue: boolean): OpportunityDetailDto {
  const o = getOpportunity(tx, id);
  if (!o) throw notFound("unknown_opportunity", "opportunity");
  return {
    ...opportunityDto(tx, o, seeValue),
    history: listHistory(tx, id).map((h) => ({
      id: h.id,
      fromStage: h.fromStage,
      toStage: h.toStage,
      mode: h.mode,
      actorType: h.actorType,
      actorId: h.actorId,
      reasonCode: h.reasonCode,
      notes: h.notes,
      sourceEventId: h.sourceEventId,
      occurredAt: h.occurredAt,
    })),
    qualificationEvents: listQualificationEvents(tx, id),
    outcomes: listOutcomes(tx, id).map(outcomeDto),
    feedback: listFeedback(tx, id).map(feedbackDto),
  };
}

export const ListQuerySchema = z
  .object({
    state: z.enum(["open", "closed"]).optional(),
    stage: z.enum(STAGES).optional(),
    offerKey: z.string().min(1).max(60).optional(),
    icp: z.enum(["all", "icp_1", "icp_2"]).optional(),
    accountId: z.string().min(1).max(100).optional(),
    flag: z.enum(["icp_excluded", "trigger_corrected"]).optional(),
    format: z.enum(["json", "csv"]).optional(),
  })
  .strict();

export class PipelineReader {
  constructor(private readonly db: SqliteDatabase) {}

  list(actor: CatalogueActor, rawQuery: unknown): { items: OpportunityDto[] } | { csv: string } {
    return audited(this.db, actor, "opportunity.read.refused", "opportunity", null, () => {
      requireHuman(actor, "opportunities.read");
      const q = parseOrThrow(ListQuerySchema, rawQuery ?? {});
      const seeValue = holds(actor, "opportunities.value.read");
      return this.db.transaction((tx) => {
        const where: string[] = [];
        const args: string[] = [];
        const filter = (clause: string, value: string | undefined) => {
          if (value === undefined) return;
          where.push(clause);
          args.push(value);
        };
        filter("o.state = ?", q.state);
        filter("o.stage = ?", q.stage);
        filter("o.offer_key = ?", q.offerKey);
        filter("o.account_id = ?", q.accountId);
        filter("EXISTS (SELECT 1 FROM json_each(o.flags_json) WHERE value = ?)", q.flag);
        const rows = tx
          .prepare(
            `SELECT o.id FROM opportunity o ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
             ORDER BY o.created_at, o.rowid`,
          )
          .all(...args) as { id: string }[];
        const wantIcp = q.icp && q.icp !== "all" ? (q.icp === "icp_1" ? "icp1" : "icp2") : null;
        const items = rows
          .map((r) => getOpportunity(tx, r.id)!)
          .filter((o) => wantIcp === null || currentFit(tx, o.accountId).icp === wantIcp)
          .map((o) => opportunityDto(tx, o, seeValue));
        if (q.format !== "csv") return { items };
        const cols = [
          "id",
          "accountId",
          "accountName",
          "stage",
          "state",
          "offerKey",
          "paidTypeKey",
          "ownerUserId",
          "flags",
          "createdAt",
          "closedAt",
          ...(seeValue ? ["valueAmountMinor", "valueCurrency"] : []),
        ];
        return {
          csv: toCsv(
            cols,
            items.map((i) => [
              i.id,
              i.accountId,
              i.accountName,
              i.stage,
              i.state,
              i.offerKey,
              i.paidTypeKey,
              i.ownerUserId,
              i.flags.join(" "),
              i.createdAt,
              i.closedAt,
              ...(seeValue ? [i.value?.amountMinor ?? null, i.value?.currency ?? null] : []),
            ]),
          ),
        };
      });
    });
  }

  get(actor: CatalogueActor, id: string): OpportunityDetailDto {
    return audited(this.db, actor, "opportunity.read.refused", "opportunity", id, () => {
      requireHuman(actor, "opportunities.read");
      return this.db.transaction((tx) =>
        detailIn(tx, id, holds(actor, "opportunities.value.read")),
      );
    });
  }
}

// ---- public reads for other modules (no permission check; identifiers, codes and times only) ----------------

/** The opportunity of an account that is open now, if any. */
export function openOpportunityOfAccount(
  tx: Tx,
  accountId: string,
): { id: string; stage: Stage } | null {
  const r = tx
    .prepare("SELECT id, stage FROM opportunity WHERE account_id = ? AND state = 'open'")
    .get(accountId) as { id: string; stage: Stage } | undefined;
  return r ?? null;
}

/** Outcomes that reference a hypothesis (material for feature 004's review; they never change it). */
export function outcomesForHypothesis(
  tx: Tx,
  hypothesisId: string,
): {
  outcomeId: string;
  opportunityId: string;
  result: string;
  verdict: string;
  recordedAt: string;
}[] {
  const rows = tx
    .prepare(
      "SELECT id, opportunity_id, result, hypotheses_json, recorded_at FROM outcome ORDER BY recorded_at, rowid",
    )
    .all() as {
    id: string;
    opportunity_id: string;
    result: string;
    hypotheses_json: string;
    recorded_at: string;
  }[];
  const out: ReturnType<typeof outcomesForHypothesis> = [];
  for (const r of rows) {
    for (const h of JSON.parse(r.hypotheses_json) as { hypothesisId: string; verdict: string }[]) {
      if (h.hypothesisId === hypothesisId) {
        out.push({
          outcomeId: r.id,
          opportunityId: r.opportunity_id,
          result: r.result,
          verdict: h.verdict,
          recordedAt: r.recorded_at,
        });
      }
    }
  }
  return out;
}

/** An outcome's opportunity, result and offer, and whether it corrects an earlier one (for the analytics ledger). */
export function outcomeSource(
  tx: Tx,
  outcomeId: string,
): {
  opportunityId: string;
  result: string;
  offerKey: string | null;
  isCorrection: boolean;
} | null {
  const r = tx
    .prepare("SELECT opportunity_id, result, offer_key, corrects_id FROM outcome WHERE id = ?")
    .get(outcomeId) as
    | {
        opportunity_id: string;
        result: string;
        offer_key: string | null;
        corrects_id: string | null;
      }
    | undefined;
  return r
    ? {
        opportunityId: r.opportunity_id,
        result: r.result,
        offerKey: r.offer_key,
        isCorrection: r.corrects_id !== null,
      }
    : null;
}

/** The sum of each opportunity's current buyer-confirmed value, by currency (only for callers with the value right). */
export function currentValueTotals(
  tx: Tx,
  accountIds?: readonly string[],
): { currency: string; sumMinor: number; count: number }[] {
  const rows = tx
    .prepare(
      `SELECT v.currency, v.amount_minor, o.account_id FROM opportunity_value v
       JOIN opportunity o ON o.id = v.opportunity_id
       WHERE v.rowid = (SELECT max(rowid) FROM opportunity_value w WHERE w.opportunity_id = v.opportunity_id)`,
    )
    .all() as { currency: string; amount_minor: number; account_id: string }[];
  const keep = accountIds ? new Set(accountIds) : null;
  const totals = new Map<string, { sumMinor: number; count: number }>();
  for (const r of rows) {
    if (keep && !keep.has(r.account_id)) continue;
    const t = totals.get(r.currency) ?? { sumMinor: 0, count: 0 };
    t.sumMinor += r.amount_minor;
    t.count += 1;
    totals.set(r.currency, t);
  }
  return [...totals.entries()].sort().map(([currency, t]) => ({ currency, ...t }));
}
