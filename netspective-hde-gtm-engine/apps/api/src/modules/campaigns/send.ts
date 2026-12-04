import type { SqliteDatabase, Tx } from "@gtm/db";
import { rateAllowance, sendGate, type AttemptFact } from "@gtm/domain";
import { emailErrorClass, type EmailProvider } from "@gtm/providers";
import { v7 as uuidv7 } from "uuid";
import {
  audited,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { recordAudit } from "../audit/index.js";
import { contactById } from "../contacts/index.js";
import type { AssetService } from "../content/index.js";
import type { JobService } from "../jobs/index.js";
import type { ConsentReader } from "../offers/index.js";
import { auditChange, notFound, refuse } from "./actor.js";
import { eligibilityFor, storeCheck } from "./eligibility.js";
import { emitMessageQueued, emitMessageSent, emitMessageSkipped, type EventCtx } from "./events.js";
import type { MessageService } from "./messages.js";
import {
  getCampaign,
  getMessage,
  getRecipient,
  messagesOfCampaign,
  moveCampaign,
  type MessageRow,
} from "./repository.js";
import { activeIdentity } from "./settings.js";

// The send pipeline (feature 009 US7, research R-14, R-15). Queue: each covered message becomes `queued`
// with a `message.queued` event in the same transaction. Release: enqueue `email.send` jobs within the rate
// limits, keyed {recipient}:{version}:{attempts}. Send job: the pre-send gate (approval cover, content and
// claims, eligibility again, identity, jurisdiction, sending on), then a compare-and-set queued -> sending,
// one attempt row, the provider call, and the result. Idempotence: the job key, the unique message version,
// the compare-and-set and the stored provider message id. A temporary error waits and retries; an ambiguous
// one is never retried; nothing is ever sent to an address read anywhere but the contact record at send time.

export const SEND_QUEUE = "email.send";
export const RELEASE_QUEUE = "email.release";

export interface SendSettings {
  sendingOn: () => boolean;
  limits: { perSecond: number; perHour: number; perDomainPerHour: number };
  maxAttempts: number;
  now?: () => Date;
}

const SYSTEM: EventCtx = { userId: null, actorType: "system", correlationId: null };
const domainOf = (address: string | null) => address?.split("@")[1]?.toLowerCase() ?? "unknown";

export class SendService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly provider: EmailProvider,
    private readonly jobs: JobService,
    private readonly assets: AssetService,
    private readonly messages: MessageService,
    private readonly consent: ConsentReader,
    private readonly settings: SendSettings,
  ) {}

  private now(): Date {
    return (this.settings.now ?? (() => new Date()))();
  }

  queue(actor: CatalogueActor, campaignId: string) {
    return audited(this.db, actor, "campaign.send", "campaign", campaignId, () => {
      requirePermission(actor, "campaigns.send");
      const now = nowOf(actor);
      const at = now.toISOString();
      return this.db.transaction((tx) => {
        const c = getCampaign(tx, campaignId);
        if (!c) throw notFound("unknown_campaign", "campaign");
        if (c.state !== "approved") {
          throw refuse(
            409,
            c.state === "awaiting_approval" || c.state === "draft"
              ? ["approval_required"]
              : ["campaign_not_approved"],
            "The campaign must be approved before it is queued.",
          );
        }
        const messages = messagesOfCampaign(tx, campaignId).filter(
          (m) => getRecipient(tx, m.campaign_recipient_id)!.state === "included",
        );
        const uncovered = messages.filter((m) => {
          const cover = this.messages.cover(tx, m, now);
          return m.state !== "approved" || (cover !== "covered" && cover !== "not_needed");
        });
        if (uncovered.length > 0) {
          throw refuse(
            409,
            ["approval_required"],
            "Some messages need an approval record over their exact version.",
          );
        }
        for (const m of messages) {
          tx.prepare(
            "UPDATE message SET state = 'queued', queued_at = ?, updated_at = ? WHERE id = ?",
          ).run(at, at, m.id);
          emitMessageQueued(tx, { ...actor }, m.id, campaignId);
        }
        moveCampaign(tx, c, "sending", actor.userId as string, at);
        auditChange(
          tx,
          actor,
          "campaign.send",
          { type: "campaign", id: campaignId },
          {
            queued: messages.length,
            sending_on: this.settings.sendingOn(),
          },
        );
        return { campaignId, queued: messages.length, sendingOn: this.settings.sendingOn() };
      });
    });
  }

  /** Enqueue send jobs for queued messages whose retry time has passed, within the rate limits. */
  release(): number {
    const now = this.now();
    const at = now.toISOString();
    const queued = this.db.raw
      .prepare(
        `SELECT m.id, m.campaign_recipient_id, m.message_version, m.attempts, m.retry_after, r.contact_id FROM message m
         JOIN campaign_recipient r ON r.id = m.campaign_recipient_id
         WHERE m.state = 'queued' AND (m.retry_after IS NULL OR m.retry_after <= ?)
         ORDER BY m.queued_at, m.rowid LIMIT 500`,
      )
      .all(at) as {
      id: string;
      campaign_recipient_id: string;
      message_version: number;
      attempts: number;
      retry_after: string | null;
      contact_id: string;
    }[];
    if (queued.length === 0) return 0;
    const attempts = (
      this.db.raw
        .prepare(
          "SELECT started_at, outcome, recipient_domain FROM send_attempt WHERE started_at > ?",
        )
        .all(new Date(now.getTime() - 3_600_000).toISOString()) as {
        started_at: string;
        outcome: AttemptFact["outcome"];
        recipient_domain: string;
      }[]
    ).map((a) => ({ startedAt: a.started_at, outcome: a.outcome, domain: a.recipient_domain }));
    const withDomain = queued.map((q) => ({
      id: q.id,
      domain: domainOf(contactById(this.db.raw, q.contact_id)?.businessEmail ?? null),
    }));
    const { start } = rateAllowance(now, attempts, this.settings.limits, withDomain);
    let enqueued = 0;
    for (const id of start) {
      const q = queued.find((x) => x.id === id)!;
      const r = this.jobs.enqueue({
        queue: SEND_QUEUE,
        // One job per try. A message held (sending off, identity unverified) or waiting on the rate keeps
        // its attempt count, so its retry time names the new try.
        idempotencyKey: `${q.campaign_recipient_id}:${q.message_version}:${q.attempts}${q.retry_after ? `:${q.retry_after}` : ""}`,
        payload: { messageId: q.id },
        scheduledBy: "email.release",
      });
      if (r.created) enqueued++;
    }
    return enqueued;
  }

  /** The `email.send` job. Safe to run any number of times for the same message. */
  async send(
    messageId: string,
  ): Promise<
    "sent" | "skipped" | "held" | "ignored" | "retry" | "failed" | "unconfirmed" | "waiting"
  > {
    const now = this.now();
    const at = now.toISOString();
    const prepared = this.db.transaction((tx) => {
      const m = getMessage(tx, messageId);
      if (!m) return { kind: "ignored" as const };
      const recipient = getRecipient(tx, m.campaign_recipient_id)!;
      const campaign = getCampaign(tx, recipient.campaign_id)!;
      if (m.state !== "queued") return { kind: "ignored" as const };
      const version = this.assets.approvedVersion(
        tx,
        m.content_asset_id,
        m.content_version_no,
        now,
      );
      const eligibility = eligibilityFor(tx, this.consent, {
        accountId: recipient.account_id,
        contactId: recipient.contact_id,
        icpKey: campaign.icp_key,
      });
      storeCheck(tx, recipient.id, "send", eligibility, at);
      const identity = activeIdentity(tx);
      const gate = sendGate({
        messageState: m.state,
        cover: this.messages.cover(tx, m, now),
        contentApproved: version !== null,
        claimsUsable: version?.reliesOnClaims.every((c) => c.usable) ?? false,
        eligibility,
        identityVerified: (identity?.verified ?? false) && identity?.id === m.sender_identity_id,
        // The jurisdiction is part of the eligibility just evaluated.
        jurisdictionCovered: true,
        sendingOn: this.settings.sendingOn(),
      });
      if (!gate.ok) {
        if (gate.action === "ignore") return { kind: "ignored" as const };
        if (gate.action === "hold") {
          tx.prepare("UPDATE message SET retry_after = ?, updated_at = ? WHERE id = ?").run(
            new Date(now.getTime() + 300_000).toISOString(),
            at,
            m.id,
          );
          return { kind: "held" as const };
        }
        tx.prepare(
          "UPDATE message SET state = 'skipped', skip_code = ?, updated_at = ? WHERE id = ?",
        ).run(gate.code, at, m.id);
        tx.prepare("UPDATE campaign_recipient SET state = 'skipped' WHERE id = ?").run(
          recipient.id,
        );
        emitMessageSkipped(tx, SYSTEM, m.id, campaign.id, gate.code);
        this.audit(tx, "message.skip", m.id, { code: gate.code });
        this.finishCampaign(tx, campaign.id, at);
        return { kind: "skipped" as const };
      }
      // The rate is checked again here; over it, the message waits without a failed attempt.
      const contact = contactById(tx, recipient.contact_id);
      const domain = domainOf(contact?.businessEmail ?? null);
      const recent = (
        tx
          .prepare(
            "SELECT started_at, outcome, recipient_domain FROM send_attempt WHERE started_at > ?",
          )
          .all(new Date(now.getTime() - 3_600_000).toISOString()) as {
          started_at: string;
          outcome: AttemptFact["outcome"];
          recipient_domain: string;
        }[]
      ).map((a) => ({ startedAt: a.started_at, outcome: a.outcome, domain: a.recipient_domain }));
      if (
        rateAllowance(now, recent, this.settings.limits, [{ id: m.id, domain }]).start.length === 0
      ) {
        tx.prepare("UPDATE message SET retry_after = ?, updated_at = ? WHERE id = ?").run(
          new Date(now.getTime() + 1000).toISOString(),
          at,
          m.id,
        );
        return { kind: "waiting" as const };
      }
      const changed = tx
        .prepare(
          "UPDATE message SET state = 'sending', attempts = attempts + 1, updated_at = ? WHERE id = ? AND state = 'queued'",
        )
        .run(at, m.id).changes;
      if (changed !== 1) return { kind: "ignored" as const };
      return {
        kind: "send" as const,
        m: getMessage(tx, m.id)!,
        campaignId: campaign.id,
        recipientId: recipient.id,
        to: contact?.businessEmail ?? "",
        domain,
        identity: identity!,
      };
    });
    if (prepared.kind !== "send") return prepared.kind;

    const { m, identity } = prepared;
    const result = await this.provider.send({
      from: { name: identity.fromName, address: `team@${identity.sendingSubdomain}` },
      replyTo: identity.replyTo,
      to: prepared.to,
      subject: m.subject,
      html: m.html,
      text: m.text,
      headers: JSON.parse(m.headers_json) as Record<string, string>,
      tags: { message_id: m.id, campaign_id: prepared.campaignId },
    });
    const finished = this.now().toISOString();
    return this.db.transaction((tx) => {
      const insertAttempt = (
        outcome: AttemptFact["outcome"],
        providerId: string | null,
        code: string | null,
      ) =>
        tx
          .prepare(
            `INSERT INTO send_attempt (id, message_id, attempt_no, outcome, provider, recipient_domain, provider_message_id,
             error_code, started_at, finished_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
          )
          .run(
            uuidv7(),
            m.id,
            m.attempts,
            outcome,
            this.provider.name,
            prepared.domain,
            providerId,
            code,
            at,
            finished,
          );
      if (result.ok) {
        insertAttempt("sent", result.value.providerMessageId, null);
        tx.prepare(
          "UPDATE message SET state = 'sent', provider = ?, provider_message_id = ?, thread_ref = ?, sent_at = ?, retry_after = NULL, updated_at = ? WHERE id = ?",
        ).run(
          this.provider.name,
          result.value.providerMessageId,
          result.value.messageIdHeader ?? null,
          finished,
          finished,
          m.id,
        );
        tx.prepare("UPDATE campaign_recipient SET state = 'sent' WHERE id = ?").run(
          prepared.recipientId,
        );
        emitMessageSent(tx, SYSTEM, m.id, prepared.campaignId, this.provider.name);
        this.audit(tx, "message.send", m.id, { outcome: "sent", attempt_no: m.attempts });
        this.finishCampaign(tx, prepared.campaignId, finished);
        return "sent" as const;
      }
      const cls = emailErrorClass(result.error);
      if (cls === "retryable") {
        insertAttempt("retryable", null, result.error.code);
        const backoff = Math.min(3_600_000, 30_000 * 2 ** Math.max(0, m.attempts - 1));
        tx.prepare(
          "UPDATE message SET state = 'queued', retry_after = ?, updated_at = ? WHERE id = ?",
        ).run(new Date(Date.parse(finished) + backoff).toISOString(), finished, m.id);
        this.audit(tx, "message.send", m.id, {
          outcome: "retryable",
          code: result.error.code,
          attempt_no: m.attempts,
        });
        return "retry" as const;
      }
      if (cls === "permanent") {
        insertAttempt("permanent", null, result.error.code);
        tx.prepare(
          "UPDATE message SET state = 'failed', skip_code = ?, updated_at = ? WHERE id = ?",
        ).run(result.error.code, finished, m.id);
        tx.prepare("UPDATE campaign_recipient SET state = 'failed' WHERE id = ?").run(
          prepared.recipientId,
        );
        this.audit(tx, "message.send", m.id, {
          outcome: "permanent",
          code: result.error.code,
          attempt_no: m.attempts,
        });
        this.finishCampaign(tx, prepared.campaignId, finished);
        return "failed" as const;
      }
      insertAttempt("ambiguous", null, result.error.code);
      tx.prepare(
        "UPDATE message SET state = 'unconfirmed', skip_code = ?, updated_at = ? WHERE id = ?",
      ).run(result.error.code, finished, m.id);
      tx.prepare("UPDATE campaign_recipient SET state = 'unconfirmed' WHERE id = ?").run(
        prepared.recipientId,
      );
      this.audit(tx, "message.send", m.id, {
        outcome: "ambiguous",
        code: result.error.code,
        attempt_no: m.attempts,
      });
      this.finishCampaign(tx, prepared.campaignId, finished);
      return "unconfirmed" as const;
    });
  }

  /** A sending campaign with nothing left queued or in flight is completed. */
  private finishCampaign(tx: Tx, campaignId: string, at: string): void {
    const c = getCampaign(tx, campaignId)!;
    if (c.state !== "sending") return;
    const open = messagesOfCampaign(tx, campaignId).some(
      (m: MessageRow) => m.state === "queued" || m.state === "sending",
    );
    if (!open) moveCampaign(tx, c, "completed", "system", at);
  }

  private audit(tx: Tx, action: string, messageId: string, after: Record<string, unknown>): void {
    recordAudit(
      tx,
      {
        actorId: null,
        actorType: "system",
        action,
        entityType: "message",
        entityId: messageId,
        outcome: "success",
        after,
        correlationId: null,
      },
      () => this.now(),
    );
  }
}
