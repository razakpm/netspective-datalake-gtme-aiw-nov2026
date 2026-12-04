import type { SqliteDatabase } from "@gtm/db";
import { toNbaExpiredPayload } from "@gtm/domain";
import { writeOutbox } from "../../platform/events/outbox.js";
import { listActiveAccountIds } from "../accounts/index.js";
import { recordAudit } from "../audit/index.js";
import { noShowsSince, workshopFacts } from "../workshops/index.js";
import type { IntentEvaluator } from "./evaluate.js";

// The nightly run (feature 011, research R-11; spec FR-025, FR-027a, SC-006): marks open actions past their
// review date expired and evaluates their accounts afresh; returns snoozed actions whose date has passed to
// evaluation (reopened if unchanged, otherwise superseded with `snooze_ended`); re-evaluates accounts with a
// workshop no-show since the last run (no event exists for a no-show); and evaluates every account that has no
// assessment yet, which is the go-live evaluation. Safe to run again: nothing expires twice and an account with an
// assessment is not evaluated again by the go-live step.

const EPOCH = "1970-01-01T00:00:00.000Z";
const SYSTEM = { userId: null, actorType: "system" as const, correlationId: null };

export class IntentNightly {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly evaluator: Pick<IntentEvaluator, "evaluate">,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async run(): Promise<{
    expired: number;
    snoozesEnded: number;
    noShows: number;
    goLive: number;
    failed: number;
  }> {
    const now = this.now();
    const at = now.toISOString();
    let failed = 0;
    const evaluate = async (
      accountId: string,
      trigger: "nightly" | "go_live",
      snoozeEnded = false,
    ) => {
      try {
        await this.evaluator.evaluate(accountId, { trigger, actor: SYSTEM, now, snoozeEnded });
        return true;
      } catch {
        failed++;
        return false;
      }
    };

    // 1. Expiry: an open action past its review date becomes expired (final), and the account is evaluated.
    const expired = this.db.transaction((tx) => {
      const rows = tx
        .prepare(
          "SELECT id, account_id FROM next_best_action WHERE state = 'open' AND review_at <= ? ORDER BY review_at",
        )
        .all(at) as { id: string; account_id: string }[];
      for (const r of rows) {
        tx.prepare(
          "UPDATE next_best_action SET state = 'expired', updated_at = ? WHERE id = ?",
        ).run(at, r.id);
        writeOutbox(
          tx,
          {
            type: "nba.expired",
            actor: { id: null, type: "system" },
            correlation_id: null,
            causation_id: null,
            idempotency_key: `nba.expired:${r.id}`,
            provenance: { source: "intent" },
            payload: toNbaExpiredPayload({ action_id: r.id, account_id: r.account_id }),
          },
          () => now,
        );
        recordAudit(
          tx,
          {
            actorId: null,
            actorType: "system",
            action: "nba.expire",
            entityType: "next_best_action",
            entityId: r.id,
            outcome: "success",
            after: { account_id: r.account_id },
            correlationId: null,
          },
          () => now,
        );
      }
      return rows;
    });
    for (const r of expired) await evaluate(r.account_id, "nightly");

    // 2. Snoozes whose date has passed.
    const snoozed = this.db.raw
      .prepare(
        "SELECT account_id FROM next_best_action WHERE state = 'snoozed' AND snoozed_until <= ? ORDER BY snoozed_until",
      )
      .all(at.slice(0, 10)) as { account_id: string }[];
    for (const s of snoozed) await evaluate(s.account_id, "nightly", true);

    // 3. Workshop no-shows since the last run (they emit no event).
    const cursor = this.db.raw
      .prepare("SELECT last_occurred_at FROM intent_cursor WHERE name = 'no_show'")
      .get() as { last_occurred_at: string } | undefined;
    const shows = noShowsSince(this.db.raw, cursor?.last_occurred_at ?? EPOCH);
    const noShowAccounts = [
      ...new Set(
        shows
          .map((s) => workshopFacts(this.db.raw, s.workshopId)?.accountId)
          .filter((a): a is string => !!a),
      ),
    ];
    for (const a of noShowAccounts) await evaluate(a, "nightly");
    const lastShow = shows.at(-1);
    if (lastShow) {
      this.db.transaction((tx) =>
        tx
          .prepare(
            `INSERT INTO intent_cursor (name, last_occurred_at, last_event_id, updated_at) VALUES ('no_show',?,?,?)
             ON CONFLICT(name) DO UPDATE SET last_occurred_at = excluded.last_occurred_at,
               last_event_id = excluded.last_event_id, updated_at = excluded.updated_at`,
          )
          .run(lastShow.at, lastShow.workshopId, at),
      );
    }

    // 4. Go-live: every account with no assessment yet (excluded ICP accounts included).
    const assessed = new Set(
      (
        this.db.raw.prepare("SELECT DISTINCT account_id FROM intent_assessment").all() as {
          account_id: string;
        }[]
      ).map((r) => r.account_id),
    );
    let goLive = 0;
    for (const accountId of listActiveAccountIds(this.db.raw)) {
      if (!assessed.has(accountId) && (await evaluate(accountId, "go_live"))) goLive++;
    }
    return {
      expired: expired.length,
      snoozesEnded: snoozed.length,
      noShows: noShowAccounts.length,
      goLive,
      failed,
    };
  }
}

/**
 * True once the day's nightly time (HH:MM, UTC as the business clock for now) has passed. The schedule enqueues
 * `intent.nightly` with a per-day idempotency key, so it runs once a day, at the first tick after that time.
 */
export function nightlyDue(nightlyAt: string, now: Date = new Date()): boolean {
  const [h, m] = nightlyAt.split(":").map(Number) as [number, number];
  return now.getUTCHours() * 60 + now.getUTCMinutes() >= h * 60 + m;
}
