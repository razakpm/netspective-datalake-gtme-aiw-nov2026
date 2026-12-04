import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  guardValue,
  snsPrecheck,
  snsSignatureValid,
  SnsEnvelopeSchema,
  verifyHmac,
  type SnsEnvelope,
} from "@gtm/domain";
import type { CertificateFetcher } from "@gtm/providers";
import { v7 as uuidv7 } from "uuid";
import { recordAudit } from "../audit/index.js";
import type { JobService } from "../jobs/index.js";
import { decodeInbound } from "./inbound.js";
import { sourceByKey, topicsOf, type SourceRow } from "./webhook-sources.js";

// The public webhook intake (feature 010, research R-02; feature 001 US5). In order: the source; the rate
// limit; the size limit on the raw bytes; the PHI guard on EVERY delivery (a block keeps metadata only); the
// verification on the raw bytes; the raw copy stored; de-duplication on (source, delivery id); one processing
// job. A failed verification is stored, audited and never processed. Responses echo nothing from the body.

export const PROCESS_QUEUE = "webhooks.process";

export type OversizedInboundHandler = (
  tx: Tx,
  input: { eventId: string; mime: string; receivedAt: string; oversized: true },
) => string;

export interface IngressSettings {
  ratePerMinute: number;
  hmacWindowSeconds: number;
  snsWindowSeconds: number;
  /** Topic ARNs allowed by configuration, beside those set on the source. */
  snsTopicArns: readonly string[];
  secret: (name: string) => string | undefined;
}

export interface IngressRequest {
  sourceKey: string;
  headers: Record<string, string | string[] | undefined>;
  rawBody: string;
}
export interface IngressResult {
  status: number;
  body: { status: "accepted" | "duplicate" } | { title: string; codes: string[] };
}

const KEPT_HEADERS = [
  "content-type",
  "x-amz-sns-message-type",
  "x-amz-sns-message-id",
  "x-amz-sns-topic-arn",
  "x-webhook-delivery-id",
  "x-webhook-timestamp",
];
const header = (h: IngressRequest["headers"], name: string): string | undefined => {
  const v = h[name];
  return Array.isArray(v) ? v[0] : v;
};
const problem = (status: number, title: string, codes: string[]): IngressResult => ({
  status,
  body: { title, codes },
});

export class WebhookIngress {
  private readonly hits = new Map<string, number[]>();
  /**
   * Feature 010: an inbound reply above the size limit is never dropped (research R-05). It is verified on the
   * full body, recorded as `oversized` metadata (no content kept), and handed here with the part of the decoded
   * message that fits within the limit, so the reply is kept without text and the opt-out rule still runs.
   */
  oversizedInbound: OversizedInboundHandler | null = null;

  constructor(
    private readonly db: SqliteDatabase,
    private readonly jobs: JobService,
    private readonly certificates: CertificateFetcher,
    private readonly settings: IngressSettings,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private audit(
    tx: Tx,
    source: SourceRow,
    outcome: "success" | "denied",
    after: Record<string, unknown>,
    id: string | null,
  ) {
    recordAudit(
      tx,
      {
        actorId: null,
        actorType: "system",
        action: "webhook.receive",
        entityType: "webhook_event",
        entityId: id,
        outcome,
        after: { source: source.key, ...after },
        correlationId: null,
      },
      this.now,
    );
  }

  private limited(key: string, limit: number): boolean {
    const t = this.now().getTime();
    const recent = (this.hits.get(key) ?? []).filter((x) => t - x < 60_000);
    recent.push(t);
    this.hits.set(key, recent);
    return recent.length > limit;
  }

  /** Store a metadata-only delivery (blocked, oversized) with no content. */
  private storeMetadata(
    tx: Tx,
    s: SourceRow,
    deliveryId: string,
    verification: "blocked_phi" | "oversized",
    code: string | null,
    processing: "pending" | "ignored" = "pending",
    kind: string | null = null,
  ) {
    const id = uuidv7();
    tx.prepare(
      `INSERT OR IGNORE INTO webhook_event (id, source_id, delivery_id, received_at, verification, failure_code,
         processing, kind) VALUES (?,?,?,?,?,?,?,?)`,
    ).run(id, s.id, deliveryId, this.now().toISOString(), verification, code, processing, kind);
    return id;
  }

  /** An inbound delivery above the size limit: verified on the full body, kept as an oversized reply. */
  private async receiveOversizedReply(
    s: SourceRow,
    req: IngressRequest,
    bytes: number,
  ): Promise<IngressResult> {
    const verified = await this.verify(s, req);
    if (!verified.ok) {
      this.db.transaction((tx) => {
        const eventId = this.storeMetadata(
          tx,
          s,
          `failed:${uuidv7()}`,
          "oversized",
          verified.code,
          "ignored",
        );
        this.audit(tx, s, "denied", { codes: [verified.code], bytes }, eventId);
      });
      return problem(401, "Not verified", [verified.code]);
    }
    const decoded = decodeInbound(s.source_type, req.rawBody) ?? "";
    // Only the part within the limit is read.
    const readable = Buffer.from(decoded, "utf8").subarray(0, s.max_body_bytes).toString("utf8");
    return this.db.transaction((tx): IngressResult => {
      const existing = tx
        .prepare("SELECT id FROM webhook_event WHERE source_id = ? AND delivery_id = ?")
        .get(s.id, verified.deliveryId) as { id: string } | undefined;
      if (existing) {
        tx.prepare(
          "UPDATE webhook_event SET duplicate_count = duplicate_count + 1 WHERE id = ?",
        ).run(existing.id);
        this.audit(tx, s, "success", { duplicate: true }, existing.id);
        return { status: 200, body: { status: "duplicate" as const } };
      }
      const eventId = this.storeMetadata(
        tx,
        s,
        verified.deliveryId,
        "oversized",
        "payload_too_large",
        "ignored",
        "replied",
      );
      this.audit(tx, s, "success", { verification: "oversized", bytes }, eventId);
      this.oversizedInbound!(tx, {
        eventId,
        mime: readable,
        receivedAt: this.now().toISOString(),
        oversized: true,
      });
      return { status: 200, body: { status: "accepted" as const } };
    });
  }

  async receive(req: IngressRequest): Promise<IngressResult> {
    const s = sourceByKey(this.db.raw, req.sourceKey);
    if (!s || s.enabled !== 1) return problem(404, "Not found", ["unknown_source"]);
    if (this.limited(s.key, this.settings.ratePerMinute)) {
      this.db.transaction((tx) => this.audit(tx, s, "denied", { codes: ["rate_limited"] }, null));
      return problem(429, "Too many requests", ["rate_limited"]);
    }
    const bytes = Buffer.byteLength(req.rawBody, "utf8");
    if (bytes > s.max_body_bytes) {
      const inbound = s.source_type === "ses_inbound" || s.source_type === "generic_inbound";
      if (inbound && this.oversizedInbound) return this.receiveOversizedReply(s, req, bytes);
      this.db.transaction((tx) => {
        const eventId = this.storeMetadata(
          tx,
          s,
          `oversized:${uuidv7()}`,
          "oversized",
          "payload_too_large",
        );
        this.audit(tx, s, "denied", { codes: ["payload_too_large"], bytes }, eventId);
      });
      return problem(413, "Payload too large", ["payload_too_large"]);
    }
    const guard = guardValue(req.rawBody);
    if (guard.decision !== "allow") {
      this.db.transaction((tx) => {
        const eventId = this.storeMetadata(
          tx,
          s,
          `blocked:${uuidv7()}`,
          "blocked_phi",
          "phi_guard",
        );
        this.audit(tx, s, "denied", { codes: ["phi_guard"], rule_ids: guard.rule_ids }, eventId);
      });
      return problem(422, "Refused", ["phi_guard"]);
    }

    const verified = await this.verify(s, req);
    const headers = Object.fromEntries(
      KEPT_HEADERS.map((k) => [k, header(req.headers, k)]).filter(([, v]) => v !== undefined),
    );
    let enqueue: string | null = null;
    const result = this.db.transaction((tx): IngressResult => {
      // A delivery that fails verification never takes the delivery id it claims, so a forged copy cannot
      // make the genuine delivery look like a duplicate.
      const deliveryId = verified.ok ? verified.deliveryId : `failed:${uuidv7()}`;
      if (verified.ok) {
        const existing = tx
          .prepare("SELECT id FROM webhook_event WHERE source_id = ? AND delivery_id = ?")
          .get(s.id, deliveryId) as { id: string } | undefined;
        if (existing) {
          tx.prepare(
            "UPDATE webhook_event SET duplicate_count = duplicate_count + 1 WHERE id = ?",
          ).run(existing.id);
          this.audit(tx, s, "success", { duplicate: true }, existing.id);
          return { status: 200, body: { status: "duplicate" as const } };
        }
      }
      const id = uuidv7();
      tx.prepare(
        `INSERT INTO webhook_event (id, source_id, delivery_id, received_at, verification, failure_code, processing,
           raw_headers_json, raw_body, kind, subscription_url_host) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(
        id,
        s.id,
        deliveryId,
        this.now().toISOString(),
        verified.ok ? "verified" : "failed",
        verified.ok ? null : verified.code,
        verified.ok
          ? verified.sns?.Type === "Notification" || !verified.sns
            ? "pending"
            : "processed"
          : "ignored",
        JSON.stringify(headers),
        req.rawBody,
        verified.ok && verified.sns && verified.sns.Type !== "Notification"
          ? verified.sns.Type
          : null,
        verified.ok && verified.sns?.SubscribeURL ? new URL(verified.sns.SubscribeURL).host : null,
      );
      if (!verified.ok) {
        this.audit(tx, s, "denied", { codes: [verified.code] }, id);
        return problem(401, "Not verified", [verified.code]);
      }
      if (verified.sns?.Type === "SubscriptionConfirmation") {
        tx.prepare(
          "INSERT INTO sns_subscription (id, source_id, topic_arn, webhook_event_id, status) VALUES (?,?,?,?, 'pending')",
        ).run(uuidv7(), s.id, verified.sns.TopicArn, id);
      } else if (!verified.sns || verified.sns.Type === "Notification") {
        enqueue = id;
      }
      this.audit(tx, s, "success", { verification: "verified" }, id);
      return { status: 200, body: { status: "accepted" as const } };
    });
    // The processing job is queued after the delivery is committed (the job service has its own transaction).
    if (enqueue) {
      this.jobs.enqueue({
        queue: PROCESS_QUEUE,
        idempotencyKey: enqueue,
        payload: { eventId: enqueue },
        scheduledBy: "webhooks.ingress",
      });
    }
    return result;
  }

  private async verify(
    s: SourceRow,
    req: IngressRequest,
  ): Promise<
    | { ok: true; deliveryId: string; sns?: SnsEnvelope }
    | { ok: false; code: string; deliveryId: string | null }
  > {
    const now = this.now();
    if (s.verification_mode === "hmac_sha256") {
      const deliveryId = header(req.headers, "x-webhook-delivery-id") ?? null;
      if (!deliveryId || deliveryId.length > 200)
        return { ok: false, code: "delivery_id_missing", deliveryId: null };
      const secret = s.secret_ref ? this.settings.secret(s.secret_ref) : undefined;
      if (!secret) return { ok: false, code: "secret_not_configured", deliveryId };
      const r = verifyHmac({
        body: req.rawBody,
        timestamp: header(req.headers, "x-webhook-timestamp"),
        signature: header(req.headers, "x-webhook-signature"),
        secret,
        previousSecret: s.previous_secret_ref
          ? this.settings.secret(s.previous_secret_ref)
          : undefined,
        previousUntil: s.previous_secret_until,
        now,
        windowSeconds: s.window_seconds || this.settings.hmacWindowSeconds,
      });
      return r.ok ? { ok: true, deliveryId } : { ok: false, code: r.code, deliveryId };
    }
    let envelope: SnsEnvelope;
    try {
      const parsed = SnsEnvelopeSchema.safeParse(JSON.parse(req.rawBody));
      if (!parsed.success) return { ok: false, code: "malformed", deliveryId: null };
      envelope = parsed.data;
    } catch {
      return { ok: false, code: "malformed", deliveryId: null };
    }
    const deliveryId = envelope.MessageId;
    const topics = [...new Set([...topicsOf(s), ...this.settings.snsTopicArns])];
    const pre = snsPrecheck(
      envelope,
      topics,
      now,
      s.window_seconds || this.settings.snsWindowSeconds,
    );
    if (!pre.ok) return { ok: false, code: pre.code, deliveryId };
    // The certificate URL comes from the unverified message: the fetcher refuses any URL off the allow-list
    // before making a call.
    const cert = await this.certificates.fetch(envelope.SigningCertURL);
    if (!cert.ok) return { ok: false, code: `certificate_${cert.error.code}`, deliveryId };
    if (!snsSignatureValid(envelope, cert.value.pem))
      return { ok: false, code: "signature_invalid", deliveryId };
    return { ok: true, deliveryId, sns: envelope };
  }
}
