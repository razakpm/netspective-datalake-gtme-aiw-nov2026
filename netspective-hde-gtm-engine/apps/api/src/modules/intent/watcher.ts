import type { SqliteDatabase, Tx } from "@gtm/db";
import { ACTION_SPECS, INTENT_RULES_V1, OFFER_ACTIONS, type NbaAction } from "@gtm/domain";
import { offerIdsByKey } from "../offers/index.js";
import { accountOfContact } from "../contacts/index.js";
import { accountOfReply, requestFacts } from "../engagement/index.js";
import { accountOfScopeRequest, qualificationFacts } from "../qualification/index.js";
import { accountOfSignal } from "../signals/index.js";
import { workshopFacts } from "../workshops/index.js";
import type { IntentEvaluator } from "./evaluate.js";

// Re-evaluation on change (feature 011, research R-08; spec FR-024, FR-027, SC-006). No dispatcher runs in the
// process (ADR-023), so `intent.watch` reads the outbox from its own cursor, maps each relevant event to the
// accounts it affects and records them in `intent_pending` (first and last seen, the event types). At the end of
// each tick, every pending account whose last event is at least `batchSeconds` old is evaluated once and leaves
// the pending list: many events close together give one evaluation. Replaying from the same cursor changes
// nothing. Events from this module are ignored; `account.created` is left to the nightly go-live evaluation.
// Bookings emit no event (feature 005), so each tick also asks feature 005's capacity for every offer an open,
// snoozed or accepted (not yet flagged) action invites to, and queues those accounts when it has no room.

const EPOCH = "1970-01-01T00:00:00.000Z";
const BATCH = 500;

type Mapper = (tx: Tx, p: Record<string, unknown>) => string[];
const str = (v: unknown) => (typeof v === "string" && v.length > 0 ? v : null);
const one = (v: string | null): string[] => (v ? [v] : []);
const direct: Mapper = (_tx, p) => one(str(p["account_id"]));
const bySignal: Mapper = (tx, p) => one(accountOfSignal(tx, String(p["signal_id"])));
const byWorkshop: Mapper = (tx, p) =>
  one(workshopFacts(tx, String(p["workshop_id"]))?.accountId ?? null);
const byQualification: Mapper = (tx, p) =>
  one(
    str(p["account_id"]) ??
      qualificationFacts(tx, String(p["qualification_id"]))?.accountId ??
      null,
  );
const byContact: Mapper = (tx, p) => one(accountOfContact(tx, String(p["contact_id"])));
const byRequest: Mapper = (tx, p) =>
  one(requestFacts(tx, String(p["request_id"]))?.accountId ?? null);
/** Capacity, offer and capability changes: every account with a current or accepted action. */
const byActions: Mapper = (tx) =>
  (
    tx
      .prepare(
        "SELECT DISTINCT account_id FROM next_best_action WHERE state IN ('open','snoozed','accepted') ORDER BY account_id",
      )
      .all() as { account_id: string }[]
  ).map((r) => r.account_id);

export const WATCHED: Readonly<Record<string, Mapper>> = {
  "icp.fit_assessed": direct,
  "signal.discovered": direct,
  "signal.reviewed": bySignal,
  "hypothesis.created": direct,
  "hypothesis.updated": direct,
  "account.researched": direct,
  "offer.recommended": direct,
  "contact.identified": direct,
  "engagement.recorded": direct,
  "problem.validated": byQualification,
  "economic_buyer.identified": byQualification,
  "funding_path.confirmed": byQualification,
  "qualification.updated": byQualification,
  "scope.requested": (tx, p) =>
    one(
      accountOfScopeRequest(tx, String(p["scope_request_id"])) ?? byQualification(tx, p)[0] ?? null,
    ),
  "buyer_statement.confirmed": bySignal,
  "workshop.requested": byWorkshop,
  "workshop.booked": byWorkshop,
  "workshop.held": byWorkshop,
  "workshop.findings_recorded": byWorkshop,
  "offer.requested": byRequest,
  "lead_magnet.downloaded": byRequest,
  "contact.unsubscribed": byContact,
  "message.unsubscribed": byContact,
  "message.replied": direct,
  "reply.classified": (tx, p) => one(accountOfReply(tx, String(p["reply_id"]))),
  "offer.capacity.changed": byActions,
  "offer.updated": byActions,
  "capability.updated": byActions,
};
export const WATCHED_EVENT_TYPES = Object.keys(WATCHED);

export class IntentWatcher {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly evaluator: Pick<IntentEvaluator, "evaluate">,
    private readonly settings: { batchSeconds: number },
    private readonly now: () => Date = () => new Date(),
    private readonly capacity?: { statusIn(tx: Tx, offerId: string, at: Date): { state: string } },
  ) {}

  /** Queue accounts whose offer action points at an offer with no room (a booking filled it). */
  checkCapacity(): number {
    if (!this.capacity) return 0;
    const capacity = this.capacity;
    return this.db.transaction((tx) => {
      const offers = OFFER_ACTIONS.map((a) => `'${a}'`).join(",");
      const rows = tx
        .prepare(
          `SELECT account_id, action FROM next_best_action WHERE action IN (${offers}) AND (state IN ('open','snoozed')
             OR (state = 'accepted' AND no_longer_allowed_rule IS NULL)) ORDER BY account_id`,
        )
        .all() as { account_id: string; action: NbaAction }[];
      if (rows.length === 0) return 0;
      const ids = offerIdsByKey(tx);
      const at = this.now();
      const room = new Map<string, boolean>();
      let queued = 0;
      for (const r of rows) {
        const key = ACTION_SPECS[r.action].offerKey!;
        if (!room.has(key)) {
          const id = ids[key];
          const state = id ? capacity.statusIn(tx, id, at).state : "unknown";
          room.set(
            key,
            state === "room" ||
              (state !== "exhausted" && INTENT_RULES_V1.noCapacityNeeded.includes(key)),
          );
        }
        if (!room.get(key))
          queued += this.queue(tx, r.account_id, "capacity_check", at.toISOString(), false);
      }
      return queued;
    });
  }

  /** Read the outbox since the cursor and queue the affected accounts. Returns events read and accounts queued. */
  collect(): { read: number; queued: number } {
    let read = 0;
    let queued = 0;
    const types = WATCHED_EVENT_TYPES.map(() => "?").join(",");
    for (;;) {
      const n = this.db.transaction((tx) => {
        const c = tx
          .prepare(
            "SELECT last_occurred_at, last_event_id FROM intent_cursor WHERE name = 'outbox'",
          )
          .get() as { last_occurred_at: string; last_event_id: string } | undefined;
        const at = c?.last_occurred_at ?? EPOCH;
        const id = c?.last_event_id ?? "";
        const rows = tx
          .prepare(
            `SELECT id, type, occurred_at, payload FROM outbox_event
             WHERE (occurred_at > ? OR (occurred_at = ? AND id > ?)) AND type IN (${types})
             ORDER BY occurred_at, id LIMIT ${BATCH}`,
          )
          .all(at, at, id, ...WATCHED_EVENT_TYPES) as {
          id: string;
          type: string;
          occurred_at: string;
          payload: string;
        }[];
        const seenAt = this.now().toISOString();
        for (const e of rows) {
          for (const accountId of WATCHED[e.type]!(
            tx,
            JSON.parse(e.payload) as Record<string, unknown>,
          )) {
            queued += this.queue(tx, accountId, e.type, seenAt);
          }
        }
        const last = rows.at(-1);
        if (last) {
          tx.prepare(
            `INSERT INTO intent_cursor (name, last_occurred_at, last_event_id, updated_at) VALUES ('outbox',?,?,?)
             ON CONFLICT(name) DO UPDATE SET last_occurred_at = excluded.last_occurred_at,
               last_event_id = excluded.last_event_id, updated_at = excluded.updated_at`,
          ).run(last.occurred_at, last.id, seenAt);
        }
        return rows.length;
      });
      read += n;
      if (n < BATCH) break;
    }
    return { read, queued };
  }

  /**
   * Put an account on the pending list (or extend its batch); returns 1 when it was not pending. A state check
   * (`extend` false) never extends a batch, so repeating it every tick cannot keep an account from coming due.
   */
  queue(tx: Tx, accountId: string, reason: string, at: string, extend = true): number {
    if (!tx.prepare("SELECT 1 FROM account WHERE id = ?").get(accountId)) return 0;
    const row = tx
      .prepare("SELECT reasons_json FROM intent_pending WHERE account_id = ?")
      .get(accountId) as { reasons_json: string } | undefined;
    if (!row) {
      tx.prepare(
        "INSERT INTO intent_pending (account_id, first_seen_at, last_seen_at, reasons_json) VALUES (?,?,?,?)",
      ).run(accountId, at, at, JSON.stringify([reason]));
      return 1;
    }
    if (!extend) return 0;
    const reasons = new Set(JSON.parse(row.reasons_json) as string[]);
    reasons.add(reason);
    tx.prepare(
      "UPDATE intent_pending SET last_seen_at = ?, reasons_json = ? WHERE account_id = ?",
    ).run(at, JSON.stringify([...reasons].sort()), accountId);
    return 0;
  }

  /** Evaluate each pending account whose last event is at least `batchSeconds` old, once, then clear it. */
  async evaluatePending(): Promise<{ evaluated: number; failed: number }> {
    const now = this.now();
    const cutoff = new Date(now.getTime() - this.settings.batchSeconds * 1000).toISOString();
    const due = this.db.raw
      .prepare(
        "SELECT account_id, last_seen_at, reasons_json FROM intent_pending WHERE last_seen_at <= ? ORDER BY first_seen_at",
      )
      .all(cutoff) as { account_id: string; last_seen_at: string; reasons_json: string }[];
    let evaluated = 0;
    let failed = 0;
    for (const p of due) {
      try {
        const reasons = JSON.parse(p.reasons_json) as string[];
        await this.evaluator.evaluate(p.account_id, {
          trigger: reasons.every((r) => r === "request") ? "request" : "event",
          actor: { userId: null, actorType: "system", correlationId: null },
          now,
        });
        evaluated++;
      } catch {
        failed++;
      }
      // Cleared only if no newer event arrived meanwhile (that one starts a new batch).
      this.db.raw
        .prepare("DELETE FROM intent_pending WHERE account_id = ? AND last_seen_at = ?")
        .run(p.account_id, p.last_seen_at);
    }
    return { evaluated, failed };
  }

  /** The `intent.watch` tick: collect, then evaluate what is due. */
  async run(): Promise<{ read: number; queued: number; evaluated: number; failed: number }> {
    const c = this.collect();
    const capacityQueued = this.checkCapacity();
    const e = await this.evaluatePending();
    return { ...c, queued: c.queued + capacityQueued, ...e };
  }
}
