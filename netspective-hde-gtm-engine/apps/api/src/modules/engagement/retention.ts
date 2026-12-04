import type { SqliteDatabase } from "@gtm/db";
import { recordAudit } from "../audit/index.js";

// Retention of webhook content and reply text (feature 010; decided 2026-12-03: three months, 90 days). After
// the period the raw headers and body of every delivery, and the subject, sender address, new text and full
// text of every reply, are removed (`body_removed_at` set). Everything else stays: delivery metadata, links,
// categories, extract decisions, signals and engagement events. Each run is audited with counts only, and
// running again changes nothing.

export const RETENTION_QUEUE = "engagement.retention";

export class EngagementRetention {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly d: { rawDays: number; bodyDays: number; now?: (() => Date) | undefined },
  ) {}

  run(): { webhookBodies: number; replyBodies: number } {
    const now = (this.d.now ?? (() => new Date()))();
    const at = now.toISOString();
    const before = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
    return this.db.transaction((tx) => {
      const webhookBodies = Number(
        tx
          .prepare(
            `UPDATE webhook_event SET raw_body = NULL, raw_headers_json = NULL, body_removed_at = ?
           WHERE received_at < ? AND (raw_body IS NOT NULL OR raw_headers_json IS NOT NULL)`,
          )
          .run(at, before(this.d.rawDays)).changes,
      );
      const replyBodies = Number(
        tx
          .prepare(
            `UPDATE inbound_reply SET subject = NULL, from_address = NULL, new_text = NULL, full_text = NULL,
             body_removed_at = ?
           WHERE received_at < ? AND body_removed_at IS NULL`,
          )
          .run(at, before(this.d.bodyDays)).changes,
      );
      if (webhookBodies > 0 || replyBodies > 0) {
        recordAudit(
          tx,
          {
            actorId: null,
            actorType: "system",
            action: "engagement.retention",
            entityType: "retention",
            entityId: null,
            outcome: "success",
            after: { webhook_bodies: webhookBodies, reply_bodies: replyBodies },
          },
          () => now,
        );
      }
      return { webhookBodies, replyBodies };
    });
  }
}
