import type { SqliteDatabase, Tx } from "@gtm/db";
import type { CertificateFetcher } from "@gtm/providers";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import {
  audited,
  auditedAsync,
  CatalogueRefusal,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { recordAudit } from "../audit/index.js";

// Webhook sources, delivery metadata and SNS subscriptions (feature 010, research R-02, R-03). Secrets are held
// by reference (an environment variable name); no response ever carries a secret or a raw body.

export interface SourceRow {
  id: string;
  key: string;
  source_type: "ses_events" | "ses_inbound" | "generic_events" | "generic_inbound";
  verification_mode: "hmac_sha256" | "sns";
  secret_ref: string | null;
  previous_secret_ref: string | null;
  previous_secret_until: string | null;
  sns_topic_arns_json: string | null;
  window_seconds: number;
  max_body_bytes: number;
  enabled: number;
}

export const UpdateSourceSchema = z
  .object({
    enabled: z.boolean().optional(),
    secretRef: z
      .string()
      .regex(/^WEBHOOK_SECRET_[A-Z0-9_]{1,60}$/)
      .optional(),
    previousSecretRef: z
      .string()
      .regex(/^WEBHOOK_PREVIOUS_SECRET_[A-Z0-9_]{1,60}$/)
      .nullable()
      .optional(),
    previousSecretUntil: z.string().datetime().nullable().optional(),
    topicArns: z
      .array(z.string().regex(/^arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]{1,256}$/))
      .max(5)
      .optional(),
    windowSeconds: z.number().int().min(30).max(86_400).optional(),
    maxBodyBytes: z.number().int().min(1024).max(1_048_576).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "at least one field" });

export const sourceByKey = (tx: Tx, key: string): SourceRow | undefined =>
  tx.prepare("SELECT * FROM webhook_source WHERE key = ?").get(key) as SourceRow | undefined;

export const topicsOf = (s: SourceRow): string[] =>
  s.sns_topic_arns_json ? (JSON.parse(s.sns_topic_arns_json) as string[]) : [];

const notFound = (code: string) => new CatalogueRefusal(404, "Not found", [code], [], "Not found.");

export class WebhookSourceService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly secret: (name: string) => string | undefined,
    private readonly certificates: CertificateFetcher,
  ) {}

  view(s: SourceRow) {
    return {
      key: s.key,
      sourceType: s.source_type,
      verificationMode: s.verification_mode,
      enabled: s.enabled === 1,
      secretConfigured: s.secret_ref !== null && Boolean(this.secret(s.secret_ref)),
      previousSecretUntil: s.previous_secret_until,
      topicArns: topicsOf(s),
      windowSeconds: s.window_seconds,
      maxBodyBytes: s.max_body_bytes,
    };
  }

  list(actor: CatalogueActor) {
    return audited(this.db, actor, "webhook_source.list", "webhook_source", null, () => {
      requirePermission(actor, "webhooks.read");
      return (
        this.db.raw
          .prepare("SELECT * FROM webhook_source ORDER BY key")
          .all() as unknown as SourceRow[]
      ).map((s) => this.view(s));
    });
  }

  update(actor: CatalogueActor, key: string, raw: unknown) {
    return audited(this.db, actor, "webhook_source.update", "webhook_source", key, () => {
      requirePermission(actor, "webhooks.manage");
      const input = parseOrThrow(UpdateSourceSchema, raw);
      return this.db.transaction((tx) => {
        const s = sourceByKey(tx, key);
        if (!s) throw notFound("unknown_source");
        const next = {
          enabled: input.enabled ?? s.enabled === 1,
          secretRef: input.secretRef ?? s.secret_ref,
          previousSecretRef:
            input.previousSecretRef !== undefined ? input.previousSecretRef : s.previous_secret_ref,
          previousSecretUntil:
            input.previousSecretUntil !== undefined
              ? input.previousSecretUntil
              : s.previous_secret_until,
          topics: input.topicArns ?? topicsOf(s),
          windowSeconds: input.windowSeconds ?? s.window_seconds,
          maxBodyBytes: input.maxBodyBytes ?? s.max_body_bytes,
        };
        if (next.enabled && s.verification_mode === "hmac_sha256" && !next.secretRef) {
          throw new CatalogueRefusal(
            422,
            "Refused",
            ["secret_required"],
            [],
            "Set a secret reference first.",
          );
        }
        if (next.enabled && s.verification_mode === "sns" && next.topics.length === 0) {
          throw new CatalogueRefusal(
            422,
            "Refused",
            ["topic_required"],
            [],
            "Set at least one topic ARN first.",
          );
        }
        tx.prepare(
          `UPDATE webhook_source SET enabled = ?, secret_ref = ?, previous_secret_ref = ?, previous_secret_until = ?,
             sns_topic_arns_json = ?, window_seconds = ?, max_body_bytes = ?, updated_at = ? WHERE id = ?`,
        ).run(
          next.enabled ? 1 : 0,
          next.secretRef,
          next.previousSecretRef,
          next.previousSecretUntil,
          next.topics.length ? JSON.stringify(next.topics) : null,
          next.windowSeconds,
          next.maxBodyBytes,
          nowOf(actor).toISOString(),
          s.id,
        );
        recordAudit(
          tx,
          {
            actorId: actor.userId,
            actorType: actor.actorType,
            action: "webhook_source.update",
            entityType: "webhook_source",
            entityId: s.id,
            outcome: "success",
            after: {
              enabled: next.enabled,
              secret_ref_set: Boolean(next.secretRef),
              topics: next.topics.length,
            },
            correlationId: actor.correlationId,
          },
          () => nowOf(actor),
        );
        return this.view(sourceByKey(tx, key)!);
      });
    });
  }

  events(actor: CatalogueActor, rawQuery: unknown) {
    return audited(this.db, actor, "webhook_event.list", "webhook_event", null, () => {
      requirePermission(actor, "webhooks.read");
      const q = z
        .object({
          source: z.string().max(40).optional(),
          verification: z.string().max(20).optional(),
          processing: z.string().max(20).optional(),
        })
        .strip()
        .parse(rawQuery ?? {});
      const rows = this.db.raw
        .prepare(
          `SELECT e.*, s.key AS source_key FROM webhook_event e JOIN webhook_source s ON s.id = e.source_id
           WHERE (? IS NULL OR s.key = ?) AND (? IS NULL OR e.verification = ?) AND (? IS NULL OR e.processing = ?)
           ORDER BY e.received_at DESC, e.rowid DESC LIMIT 200`,
        )
        .all(
          q.source ?? null,
          q.source ?? null,
          q.verification ?? null,
          q.verification ?? null,
          q.processing ?? null,
          q.processing ?? null,
        ) as {
        id: string;
        source_key: string;
        delivery_id: string;
        received_at: string;
        verification: string;
        failure_code: string | null;
        processing: string;
        kind: string | null;
        duplicate_count: number;
        body_removed_at: string | null;
      }[];
      return rows.map((r) => ({
        id: r.id,
        source: r.source_key,
        deliveryId: r.delivery_id,
        receivedAt: r.received_at,
        verification: r.verification,
        failureCode: r.failure_code,
        processing: r.processing,
        kind: r.kind,
        duplicateCount: r.duplicate_count,
        bodyRemoved: r.body_removed_at !== null,
      }));
    });
  }

  private subscriptionView(tx: Tx, id: string) {
    const r = tx
      .prepare(
        "SELECT p.*, s.key AS source_key FROM sns_subscription p JOIN webhook_source s ON s.id = p.source_id WHERE p.id = ?",
      )
      .get(id) as
      | {
          id: string;
          source_key: string;
          topic_arn: string;
          status: string;
          decided_by: string | null;
          decided_at: string | null;
        }
      | undefined;
    return r
      ? {
          id: r.id,
          source: r.source_key,
          topicArn: r.topic_arn,
          status: r.status,
          decidedBy: r.decided_by,
          decidedAt: r.decided_at,
        }
      : null;
  }

  subscriptions(actor: CatalogueActor) {
    return audited(this.db, actor, "sns_subscription.list", "sns_subscription", null, () => {
      requirePermission(actor, "webhooks.read");
      const ids = this.db.raw
        .prepare("SELECT id FROM sns_subscription ORDER BY rowid DESC")
        .all() as { id: string }[];
      return ids.map((r) => this.subscriptionView(this.db.raw, r.id)!);
    });
  }

  async decideSubscription(actor: CatalogueActor, id: string, raw: unknown) {
    return auditedAsync(
      this.db,
      actor,
      "sns_subscription.decide",
      "sns_subscription",
      id,
      async () => {
        requirePermission(actor, "webhooks.manage");
        const { decision } = parseOrThrow(
          z.object({ decision: z.enum(["confirm", "refuse"]) }).strict(),
          raw,
        );
        const row = this.db.raw
          .prepare(
            "SELECT p.status, e.raw_body FROM sns_subscription p JOIN webhook_event e ON e.id = p.webhook_event_id WHERE p.id = ?",
          )
          .get(id) as { status: string; raw_body: string | null } | undefined;
        if (!row) throw notFound("unknown_subscription");
        if (row.status !== "pending")
          throw new CatalogueRefusal(409, "Refused", ["already_decided"], [], "Already decided.");
        if (decision === "confirm") {
          const url = row.raw_body
            ? (JSON.parse(row.raw_body) as { SubscribeURL?: string }).SubscribeURL
            : undefined;
          const visited = url ? await this.certificates.visit(url) : { ok: false as const };
          if (!visited.ok) {
            throw new CatalogueRefusal(
              503,
              "Not confirmed",
              ["subscription_not_confirmed"],
              [],
              "The provider could not be reached.",
            );
          }
        }
        return this.db.transaction((tx) => {
          tx.prepare(
            "UPDATE sns_subscription SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?",
          ).run(
            decision === "confirm" ? "confirmed" : "refused",
            actor.userId,
            nowOf(actor).toISOString(),
            id,
          );
          recordAudit(
            tx,
            {
              actorId: actor.userId,
              actorType: actor.actorType,
              action: "sns_subscription.decide",
              entityType: "sns_subscription",
              entityId: id,
              outcome: "success",
              after: { decision },
              correlationId: actor.correlationId,
            },
            () => nowOf(actor),
          );
          return this.subscriptionView(tx, id)!;
        });
      },
    );
  }
}
