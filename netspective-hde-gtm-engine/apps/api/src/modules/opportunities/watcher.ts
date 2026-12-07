import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  MAPPED_EVENT_TYPES,
  advance,
  targetStagesFor,
  type EventFacts,
  type OpenStage,
  type Stage,
} from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { currentFit } from "../icp/index.js";
import { offerRequestSource } from "../engagement/index.js";
import {
  accountOfScopeRequest,
  accountQualification,
  qualificationSource,
} from "../qualification/index.js";
import { workshopSource } from "../workshops/index.js";
import { auditChange, systemActor } from "./pipeline-actor.js";
import { emitOpportunityCreated, emitStageChanged } from "./pipeline-events.js";
import type { PipelineHooks } from "./pipeline.js";
import { recordQualificationEvent } from "./qualification-events.js";
import {
  getOpportunity,
  insertHistory,
  insertOpportunity,
  listHistory,
  opportunitiesOfAccount,
  openOpportunityOf,
  updateOpportunity,
  type OpportunityRow,
} from "./pipeline-store.js";

// `opportunities.watch` (feature 012, FR-003, FR-006, FR-007, FR-041; research R-02): no dispatcher runs in the
// process (ADR-023), so the pipeline reads the outbox from its own cursor, maps each event to an account and target
// stages (`pipeline-stages-1`), and applies them forward only. Skipped stages are written as `inferred`; events
// before `go_live_at` are `backfilled`. A correction never moves an opportunity back: it sets a flag for its owner.
// Idempotent: each history entry is unique on (opportunity, source event, stage), and the cursor only advances.

export const OPPORTUNITIES_WATCH_QUEUE = "opportunities.watch";
const BATCH = 200;
const EPOCH = "1970-01-01T00:00:00.000Z";

/** Event types read for stage changes, flags and qualification events. */
export const WATCHED_EVENT_TYPES: readonly string[] = [
  ...new Set([
    ...MAPPED_EVENT_TYPES,
    "workshop.no_show",
    "qualification.updated",
    "problem.validated",
    "economic_buyer.identified",
    "funding_path.confirmed",
    "scoping_call.recorded",
  ]),
];

interface EventRow {
  id: string;
  type: string;
  occurred_at: string;
  payload: string;
}
type Payload = Record<string, unknown>;
const str = (p: Payload, k: string): string | null =>
  typeof p[k] === "string" ? (p[k] as string) : null;

interface Resolved {
  accountId: string;
  offerKey: string | null;
  facts: EventFacts;
}

/** The account (and the offer in play) an event is about, read through the owning modules' public reads. */
function resolve(tx: Tx, type: string, p: Payload): Resolved | null {
  const done = (accountId: string | null, offerKey: string | null, facts: EventFacts = {}) =>
    accountId ? { accountId, offerKey, facts } : null;
  switch (type) {
    case "account.created":
    case "account.researched":
    case "hypothesis.created":
    case "problem.validated":
    case "economic_buyer.identified":
    case "funding_path.confirmed":
    case "scoping_call.recorded":
      return done(str(p, "account_id"), str(p, "offer_id"));
    case "icp.fit_assessed":
      return done(str(p, "account_id"), null, { fit: str(p, "status") ?? "unknown" });
    case "engagement.recorded":
      return done(str(p, "account_id"), null, { engagementKind: str(p, "kind") ?? "" });
    case "message.replied":
      return done(str(p, "account_id"), null, { accountMatched: str(p, "account_id") !== null });
    case "lead_magnet.downloaded":
    case "offer.requested": {
      const req = offerRequestSource(tx, str(p, "request_id") ?? "");
      return done(req?.accountId ?? null, str(p, "offer_id") ?? req?.offerId ?? null);
    }
    case "workshop.booked":
    case "workshop.held":
    case "workshop.no_show": {
      const w = workshopSource(tx, str(p, "workshop_id") ?? "");
      return done(w?.accountId ?? str(p, "account_id"), str(p, "offer_id") ?? w?.offerId ?? null);
    }
    case "qualification.updated": {
      const q = qualificationSource(tx, str(p, "qualification_id") ?? "");
      if (!q) return null;
      const facts = accountQualification(tx, q.accountId);
      return done(q.accountId, q.offerId, {
        qualified: facts?.sqlMet === true && facts.latestOutcome === "qualified",
      });
    }
    case "scope.requested":
      return done(accountOfScopeRequest(tx, str(p, "scope_request_id") ?? ""), str(p, "offer_id"));
    default:
      return null;
  }
}

export class OpportunityWatcher {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly hooks: PipelineHooks = {},
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Read the outbox since the cursor and apply every relevant event. Returns events read and history entries written. */
  run(): { read: number; applied: number } {
    let read = 0;
    let applied = 0;
    const types = WATCHED_EVENT_TYPES.map(() => "?").join(",");
    for (;;) {
      const n = this.db.transaction((tx) => {
        const c = tx
          .prepare(
            "SELECT last_occurred_at, last_event_id, go_live_at FROM opportunity_cursor WHERE name = 'outbox'",
          )
          .get() as
          { last_occurred_at: string; last_event_id: string; go_live_at: string } | undefined;
        const at = c?.last_occurred_at ?? EPOCH;
        const id = c?.last_event_id ?? "";
        const goLive = c?.go_live_at ?? EPOCH;
        const rows = tx
          .prepare(
            `SELECT id, type, occurred_at, payload FROM outbox_event
             WHERE (occurred_at > ? OR (occurred_at = ? AND id > ?)) AND type IN (${types})
             ORDER BY occurred_at, id LIMIT ${BATCH}`,
          )
          .all(at, at, id, ...WATCHED_EVENT_TYPES) as unknown as EventRow[];
        for (const e of rows) applied += this.apply(tx, e, goLive);
        const last = rows.at(-1);
        if (last) {
          tx.prepare(
            `UPDATE opportunity_cursor SET last_occurred_at = ?, last_event_id = ?, updated_at = ? WHERE name = 'outbox'`,
          ).run(last.occurred_at, last.id, this.now().toISOString());
        }
        return rows.length;
      });
      read += n;
      if (n < BATCH) break;
    }
    return { read, applied };
  }

  private apply(tx: Tx, e: EventRow, goLive: string): number {
    const payload = JSON.parse(e.payload) as Payload;
    const r = resolve(tx, e.type, payload);
    let written = 0;
    let opp: OpportunityRow | null = null;
    if (r) {
      const actor = systemActor(this.now);
      opp = openOpportunityOf(tx, r.accountId) ?? null;
      const targets: readonly OpenStage[] = targetStagesFor(e.type, r.facts);
      const backfilled = e.occurred_at < goLive;
      const recordedAt = this.now().toISOString();

      if (!opp && targets.length > 0) {
        // The system opens only for an account that has never had an opportunity and is not excluded.
        if (
          opportunitiesOfAccount(tx, r.accountId).length === 0 &&
          currentFit(tx, r.accountId).fit !== "excluded"
        ) {
          const id = uuidv7();
          const opening = targets.includes("target_identified");
          insertOpportunity(tx, {
            id,
            accountId: r.accountId,
            stage: "target_identified",
            state: "open",
            offerKey: null,
            paidTypeKey: null,
            ownerUserId: null,
            previousId: null,
            flags: [],
            openedBy: "system",
            createdAt: recordedAt,
            updatedAt: recordedAt,
            closedAt: null,
          });
          const historyId = uuidv7();
          insertHistory(tx, {
            id: historyId,
            opportunityId: id,
            fromStage: null,
            toStage: "target_identified",
            mode: opening ? (backfilled ? "backfilled" : "auto") : "inferred",
            actorType: "system",
            actorId: null,
            reasonCode: null,
            notes: null,
            sourceEventId: e.id,
            occurredAt: e.occurred_at,
            recordedAt,
          });
          emitOpportunityCreated(tx, actor, {
            opportunityId: id,
            accountId: r.accountId,
            previousId: null,
          });
          auditChange(
            tx,
            actor,
            "opportunity.open",
            { type: "opportunity", id },
            {
              account_id: r.accountId,
              stage: "target_identified",
              source_event_id: e.id,
            },
          );
          this.hooks.onChange?.(tx, { opportunityId: id, kind: "created", changeId: historyId });
          written += 1;
          opp = getOpportunity(tx, id) ?? null;
        }
      }

      if (opp) {
        let stage: Stage = opp.stage;
        for (const entry of advance(opp.stage, targets, { backfilled })) {
          const historyId = uuidv7();
          const inserted = insertHistory(tx, {
            id: historyId,
            opportunityId: opp.id,
            fromStage: entry.fromStage,
            toStage: entry.toStage,
            mode: entry.mode,
            actorType: "system",
            actorId: null,
            reasonCode: null,
            notes: null,
            sourceEventId: e.id,
            occurredAt: e.occurred_at,
            recordedAt,
          });
          if (!inserted) continue; // replay: this entry already exists
          stage = entry.toStage;
          written += 1;
          emitStageChanged(tx, actor, {
            opportunityId: opp.id,
            accountId: opp.accountId,
            from: entry.fromStage,
            to: entry.toStage,
            mode: entry.mode,
            reasonCode: null,
          });
          auditChange(
            tx,
            actor,
            "opportunity.stage.advance",
            { type: "opportunity", id: opp.id },
            {
              from_stage: entry.fromStage,
              to_stage: entry.toStage,
              mode: entry.mode,
              source_event_id: e.id,
            },
          );
          this.hooks.onChange?.(tx, { opportunityId: opp.id, kind: "stage", changeId: historyId });
        }
        const flags = this.flagsAfter(tx, opp, e, r);
        const offerKey = r.offerKey && targets.length > 0 ? r.offerKey : null;
        const changed =
          stage !== opp.stage || flags !== null || (offerKey !== null && offerKey !== opp.offerKey);
        if (changed) {
          updateOpportunity(
            tx,
            opp.id,
            {
              ...(stage !== opp.stage ? { stage } : {}),
              ...(flags !== null ? { flags } : {}),
              ...(offerKey !== null && offerKey !== opp.offerKey ? { offerKey } : {}),
            },
            recordedAt,
          );
          opp = getOpportunity(tx, opp.id) ?? null;
        }
      }
    }
    recordQualificationEvent(
      tx,
      { id: e.id, type: e.type, occurredAt: e.occurred_at, payload },
      opp,
    );
    return written;
  }

  /** The new flag set when this event changes it (null when it does not). Never closes or moves back. */
  private flagsAfter(tx: Tx, opp: OpportunityRow, e: EventRow, r: Resolved): string[] | null {
    const flags = new Set(opp.flags);
    if (e.type === "icp.fit_assessed") {
      if (currentFit(tx, r.accountId).fit === "excluded") flags.add("icp_excluded");
      else flags.delete("icp_excluded");
    }
    if (e.type === "workshop.no_show") {
      const payload = JSON.parse(e.payload) as Payload;
      const workshopId = str(payload, "workshop_id");
      const held = (
        tx
          .prepare(
            "SELECT id FROM outbox_event WHERE type = 'workshop.held' AND json_extract(payload, '$.workshop_id') = ?",
          )
          .all(workshopId) as { id: string }[]
      ).map((h) => h.id);
      const advancedByIt = listHistory(tx, opp.id).some(
        (h) =>
          h.toStage === "session_held" &&
          h.sourceEventId !== null &&
          held.includes(h.sourceEventId),
      );
      if (advancedByIt) flags.add("trigger_corrected");
    }
    const next = [...flags].sort();
    const same = next.length === opp.flags.length && next.every((f) => opp.flags.includes(f));
    return same ? null : next;
  }
}
