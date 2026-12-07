import type { SqliteDatabase, Tx } from "@gtm/db";
import type { CrmOpportunityPush, CrmProvider } from "@gtm/providers";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import { audited, nowOf, type CatalogueActor } from "../../platform/catalogue.js";
import { getAccount } from "../accounts/index.js";
import { auditChange, notFound, refuse, requireHuman, systemActor } from "./pipeline-actor.js";
import type { PipelineHooks } from "./pipeline.js";

// The optional, push-only CRM sync (feature 012, US6, FR-034 to FR-037; research R-12; open question #15). With no
// provider configured nothing is queued and nothing is sent. With one, every opportunity creation, stage change,
// outcome and buyer-confirmed value is queued in the same transaction as the change (so a CRM outage can never block
// or undo it), then pushed in order by the `crm.push` job with retries. Nothing is pulled except the CRM's own
// reference. The payload is codes, names and the one buyer-confirmed value: no contact, note or evidence.

export const CRM_PUSH_QUEUE = "crm.push";
const BACKOFF_BASE_SECONDS = 30;
const BATCH = 50;

export interface CrmPushDto {
  id: string;
  opportunityId: string;
  changeId: string;
  state: "pending" | "sent" | "failed";
  attempts: number;
  lastError: string | null;
  nextAttemptAt: string | null;
}
type Raw = Record<string, unknown>;
const dto = (r: Raw): CrmPushDto => ({
  id: r["id"] as string,
  opportunityId: r["opportunity_id"] as string,
  changeId: r["change_id"] as string,
  state: r["state"] as CrmPushDto["state"],
  attempts: r["attempts"] as number,
  lastError: (r["last_error"] as string | null) ?? null,
  nextAttemptAt: (r["next_attempt_at"] as string | null) ?? null,
});

export class CrmSync {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly provider: CrmProvider | null,
    private readonly maxAttempts: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  get providerName(): "none" | "fake" {
    return this.provider === null ? "none" : "fake";
  }

  /** The hook the pipeline services call inside their transaction for each change. A no-op with no provider. */
  readonly hooks: PipelineHooks = {
    onChange: (tx, c) => this.enqueue(tx, c),
  };

  enqueue(
    tx: Tx,
    c: { opportunityId: string; kind: "created" | "stage" | "outcome" | "value"; changeId: string },
  ): void {
    if (this.provider === null) return;
    const o = tx
      .prepare("SELECT account_id, stage FROM opportunity WHERE id = ?")
      .get(c.opportunityId) as { account_id: string; stage: string } | undefined;
    if (!o) return;
    // The stage of a change is the stage that change reached (the opportunity row may already be further along).
    const history =
      c.kind === "stage" || c.kind === "created"
        ? (tx
            .prepare("SELECT to_stage, reason_code FROM opportunity_stage_history WHERE id = ?")
            .get(c.changeId) as { to_stage: string; reason_code: string | null } | undefined)
        : undefined;
    const reason =
      c.kind === "outcome"
        ? (
            tx.prepare("SELECT reason_code FROM outcome WHERE id = ?").get(c.changeId) as
              { reason_code: string } | undefined
          )?.reason_code
        : (history?.reason_code ?? null);
    const value = tx
      .prepare(
        "SELECT amount_minor, currency FROM opportunity_value WHERE opportunity_id = ? ORDER BY recorded_at DESC, rowid DESC LIMIT 1",
      )
      .get(c.opportunityId) as { amount_minor: number; currency: string } | undefined;
    const now = this.now().toISOString();
    const payload: Omit<CrmOpportunityPush, "crmRef"> = {
      reference: c.opportunityId,
      accountName: getAccount(tx, o.account_id)?.name ?? "",
      stage: history?.to_stage ?? o.stage,
      occurredAt: now,
      reasonCode: reason ?? null,
      value: value ? { amountMinor: value.amount_minor, currency: value.currency } : null,
    };
    tx.prepare(
      `INSERT OR IGNORE INTO crm_push (id, opportunity_id, change_id, payload_json, state, attempts, last_error,
         next_attempt_at, created_at, updated_at) VALUES (?,?,?,?,'pending',0,NULL,?,?,?)`,
    ).run(uuidv7(), c.opportunityId, c.changeId, JSON.stringify(payload), now, now, now);
  }

  /** Send the pending pushes that are due, in order per opportunity. A failure never touches the opportunity. */
  async run(): Promise<{ sent: number; failed: number; retried: number }> {
    const provider = this.provider;
    if (provider === null) return { sent: 0, failed: 0, retried: 0 };
    let sent = 0;
    let failed = 0;
    let retried = 0;
    // Each pass sends the next pending push of every opportunity whose earlier pushes are all sent (so order is kept);
    // keep going while a pass sends something.
    for (let pass = 0; pass < 20; pass++) {
      const before = sent;
      const at = this.now().toISOString();
      const due = this.db.raw
        .prepare(
          `SELECT p.* FROM crm_push p WHERE p.state = 'pending' AND p.next_attempt_at <= ?
             AND NOT EXISTS (SELECT 1 FROM crm_push q WHERE q.opportunity_id = p.opportunity_id AND q.state <> 'sent' AND q.rowid < p.rowid)
           ORDER BY p.rowid LIMIT ${BATCH}`,
        )
        .all(at) as Raw[];
      for (const row of due) {
        const opportunityId = row["opportunity_id"] as string;
        const link = this.db.raw
          .prepare("SELECT crm_ref FROM crm_link WHERE opportunity_id = ?")
          .get(opportunityId) as { crm_ref: string } | undefined;
        const payload = JSON.parse(row["payload_json"] as string) as CrmOpportunityPush;
        const result = await provider.upsertOpportunity(
          { ...payload, crmRef: link?.crm_ref ?? null },
          row["change_id"] as string,
        );
        const attempts = (row["attempts"] as number) + 1;
        const now = this.now().toISOString();
        if (result.ok) {
          this.db.transaction((tx) => {
            tx.prepare(
              "UPDATE crm_push SET state = 'sent', attempts = ?, last_error = NULL, updated_at = ? WHERE id = ?",
            ).run(attempts, now, row["id"] as string);
            tx.prepare(
              `INSERT INTO crm_link (opportunity_id, crm_ref, updated_at) VALUES (?,?,?)
               ON CONFLICT(opportunity_id) DO UPDATE SET crm_ref = excluded.crm_ref, updated_at = excluded.updated_at`,
            ).run(opportunityId, result.value.crmRef, now);
          });
          sent += 1;
        } else if (!result.error.retryable || attempts >= this.maxAttempts) {
          this.db.transaction((tx) => {
            tx.prepare(
              "UPDATE crm_push SET state = 'failed', attempts = ?, last_error = ?, updated_at = ? WHERE id = ?",
            ).run(attempts, result.error.code, now, row["id"] as string);
            auditChange(
              tx,
              systemActor(this.now),
              "crm.push.failed",
              { type: "crm_push", id: row["id"] as string },
              {
                opportunity_id: opportunityId,
                attempts,
                error_code: result.error.code,
              },
            );
          });
          failed += 1;
        } else {
          const next = new Date(
            this.now().getTime() + BACKOFF_BASE_SECONDS * 2 ** (attempts - 1) * 1000,
          ).toISOString();
          this.db.raw
            .prepare(
              "UPDATE crm_push SET attempts = ?, last_error = ?, next_attempt_at = ?, updated_at = ? WHERE id = ?",
            )
            .run(attempts, result.error.code, next, now, row["id"] as string);
          retried += 1;
        }
      }
      if (sent === before) break;
    }
    return { sent, failed, retried };
  }

  list(
    actor: CatalogueActor,
    rawQuery: unknown,
  ): { provider: "none" | "fake"; items: CrmPushDto[] } {
    return audited(this.db, actor, "crm.read.refused", "crm_push", null, () => {
      requireHuman(actor, "crm.manage");
      const q = parseOrThrow(
        z.object({ state: z.enum(["pending", "sent", "failed"]).optional() }).strict(),
        rawQuery ?? {},
      );
      const rows = this.db.raw
        .prepare(`SELECT * FROM crm_push ${q.state ? "WHERE state = ?" : ""} ORDER BY rowid`)
        .all(...(q.state ? [q.state] : [])) as Raw[];
      return { provider: this.providerName, items: rows.map(dto) };
    });
  }

  retry(actor: CatalogueActor, id: string): CrmPushDto {
    return audited(this.db, actor, "crm.retry.refused", "crm_push", id, () => {
      requireHuman(actor, "crm.manage");
      return this.db.transaction((tx) => {
        const row = tx.prepare("SELECT * FROM crm_push WHERE id = ?").get(id) as Raw | undefined;
        if (!row) throw notFound("unknown_push", "CRM push");
        if (row["state"] !== "failed")
          throw refuse(409, ["not_failed"], "Only a failed push can be retried.");
        const now = nowOf(actor).toISOString();
        tx.prepare(
          "UPDATE crm_push SET state = 'pending', attempts = 0, last_error = NULL, next_attempt_at = ?, updated_at = ? WHERE id = ?",
        ).run(now, now, id);
        auditChange(
          tx,
          actor,
          "crm.push.retry",
          { type: "crm_push", id },
          { opportunity_id: row["opportunity_id"] as string },
        );
        return dto(tx.prepare("SELECT * FROM crm_push WHERE id = ?").get(id) as Raw);
      });
    });
  }
}
