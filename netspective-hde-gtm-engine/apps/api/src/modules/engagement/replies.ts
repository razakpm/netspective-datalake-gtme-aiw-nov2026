import type { SqliteDatabase, Tx } from "@gtm/db";
import { REPLY_CLASSIFICATION_CATEGORIES, type ReplyClassification } from "@gtm/ai-contracts";
import { toReplyClassifiedPayload, verifyExtracts } from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import { writeOutbox } from "../../platform/events/outbox.js";
import {
  audited,
  auditedAsync,
  CatalogueRefusal,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { getAccount } from "../accounts/index.js";
import { recordAudit } from "../audit/index.js";
import { recipientOfMessage } from "../campaigns/index.js";
import { applyOptOut, contactById, contactIdByEmailHash } from "../contacts/index.js";
import { callReplyModel, type ReplyModelDeps } from "./classify.js";
import { recordEngagement } from "./engagement-events.js";

// The reply inbox (feature 010 US3; spec FR-015, FR-021 to FR-028). Reads need `replies.read`; every change
// needs `replies.triage` and a human. The assistant's category and extracts are suggestions: they are stored
// beside the operator's, never confirm anything, and never suppress anyone (an assistant "unsubscribe request"
// the rule did not catch opens an opt-out review for a person to confirm). A held reply is never shown to a
// model. Every change and every refusal is audited, with identifiers only.

interface ReplyRow {
  id: string;
  webhook_event_id: string;
  message_id: string | null;
  account_id: string | null;
  contact_id: string | null;
  match_method: "thread" | "address" | "manual" | "none";
  from_hash: string;
  from_other_address: number;
  subject: string | null;
  new_text: string | null;
  attachments: number;
  auto_submitted: number;
  hold: "none" | "held_phi" | "oversized";
  unsubscribe_rule: "matched" | "not_matched";
  read_at: string | null;
  received_at: string;
}
interface AnalysisRow {
  id: string;
  source: "assistant" | "operator";
  category: string;
  confidence: string | null;
  rationale: string | null;
  injection_suspected: number;
  dropped_extracts: number;
  set_by: string | null;
  created_at: string;
}

const Filter = z
  .object({
    filter: z
      .enum(["all", "unread", "held", "unmatched", "optout_review", "awaiting_approval"])
      .optional(),
    category: z.enum(REPLY_CLASSIFICATION_CATEGORIES).optional(),
  })
  .strict();
const LinkBody = z.object({ messageId: z.string().min(1).max(100) }).strict();
const ClassifyBody = z
  .object({ category: z.enum(REPLY_CLASSIFICATION_CATEGORIES).optional() })
  .strict();
const OptOutBody = z.object({ decision: z.enum(["confirm", "dismiss"]) }).strict();

const notFound = () =>
  new CatalogueRefusal(404, "Not found", ["reply_not_found"], [], "Not found.");
const conflict = (code: string, detail: string) =>
  new CatalogueRefusal(409, "Conflict", [code], [], detail);

function requireHuman(actor: CatalogueActor) {
  if (actor.actorType !== "human")
    throw new CatalogueRefusal(
      403,
      "Forbidden",
      ["human_required"],
      [],
      "Only a person can do this.",
    );
}

export class ReplyService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly model: ReplyModelDeps,
  ) {}

  private row(tx: Tx, id: string): ReplyRow {
    const r = tx.prepare("SELECT * FROM inbound_reply WHERE id = ?").get(id) as
      ReplyRow | undefined;
    if (!r) throw notFound();
    return r;
  }

  private analyses(tx: Tx, id: string): AnalysisRow[] {
    return tx
      .prepare("SELECT * FROM reply_analysis WHERE reply_id = ? ORDER BY created_at, rowid")
      .all(id) as unknown as AnalysisRow[];
  }

  /** The reply's category: the latest operator analysis, else the latest assistant one. */
  private current(analyses: AnalysisRow[]): AnalysisRow | null {
    const pick = (s: string) => [...analyses].reverse().find((a) => a.source === s);
    return pick("operator") ?? pick("assistant") ?? null;
  }

  private review(tx: Tx, id: string): string | null {
    const r = tx.prepare("SELECT status FROM optout_review WHERE reply_id = ?").get(id) as
      { status: string } | undefined;
    return r?.status ?? null;
  }

  private summary(tx: Tx, r: ReplyRow) {
    const current = this.current(this.analyses(tx, r.id));
    return {
      id: r.id,
      receivedAt: r.received_at,
      accountId: r.account_id,
      accountName: r.account_id ? (getAccount(tx, r.account_id)?.name ?? null) : null,
      category: current?.category ?? null,
      categorySource: current?.source ?? null,
      hold: r.hold,
      matched: r.match_method !== "none",
      read: r.read_at !== null,
      unsubscribeRule: r.unsubscribe_rule,
      optOutReview: this.review(tx, r.id),
      preview: r.hold === "none" && r.new_text !== null ? r.new_text.slice(0, 140) : null,
    };
  }

  private detail(tx: Tx, id: string) {
    const r = this.row(tx, id);
    const draft = tx
      .prepare(
        "SELECT id FROM reply_draft WHERE reply_id = ? AND state NOT IN ('sent','cancelled') LIMIT 1",
      )
      .get(id) as { id: string } | undefined;
    return {
      ...this.summary(tx, r),
      messageId: r.message_id,
      contactId: r.contact_id,
      matchMethod: r.match_method,
      fromOtherAddress: r.from_other_address === 1,
      subject: r.hold === "none" ? r.subject : null,
      newText: r.hold === "none" ? r.new_text : null,
      attachments: r.attachments,
      autoSubmitted: r.auto_submitted === 1,
      analyses: this.analyses(tx, id).map((a) => ({
        id: a.id,
        source: a.source,
        category: a.category,
        confidence: a.confidence,
        rationale: a.rationale,
        injectionSuspected: a.injection_suspected === 1,
        droppedExtracts: a.dropped_extracts,
        setBy: a.set_by,
        createdAt: a.created_at,
      })),
      extracts: (
        tx
          .prepare("SELECT * FROM reply_extract WHERE reply_id = ? ORDER BY rowid")
          .all(id) as Record<string, string | null>[]
      ).map((e) => ({
        id: e["id"],
        kind: e["kind"],
        text: e["text"],
        quote: e["quote"],
        status: e["status"],
        confirmedText: e["confirmed_text"],
        signalId: e["signal_id"],
        decidedBy: e["decided_by"],
        decidedAt: e["decided_at"],
      })),
      draftId: draft?.id ?? null,
    };
  }

  private audit(
    tx: Tx,
    actor: CatalogueActor,
    action: string,
    id: string,
    after: Record<string, unknown>,
  ) {
    recordAudit(
      tx,
      {
        actorId: actor.userId,
        actorType: actor.actorType,
        action,
        entityType: "inbound_reply",
        entityId: id,
        outcome: "success",
        after,
        correlationId: actor.correlationId,
      },
      () => nowOf(actor),
    );
  }

  list(actor: CatalogueActor, rawQuery: unknown) {
    return audited(this.db, actor, "reply.list", "inbound_reply", null, () => {
      requirePermission(actor, "replies.read");
      const q = parseOrThrow(Filter, rawQuery ?? {});
      const where: Record<string, string> = {
        all: "1=1",
        unread: "r.read_at IS NULL",
        held: "r.hold <> 'none'",
        unmatched: "r.match_method = 'none'",
        optout_review:
          "EXISTS (SELECT 1 FROM optout_review o WHERE o.reply_id = r.id AND o.status = 'pending')",
        // Feature 013: a reply with a draft that a person has not yet approved.
        awaiting_approval:
          "EXISTS (SELECT 1 FROM reply_draft d WHERE d.reply_id = r.id AND d.state = 'draft')",
      };
      const tx = this.db.raw;
      const rows = tx
        .prepare(
          `SELECT r.* FROM inbound_reply r WHERE ${where[q.filter ?? "all"]}
           ORDER BY r.received_at DESC, r.rowid DESC LIMIT 500`,
        )
        .all() as unknown as ReplyRow[];
      return rows
        .map((r) => this.summary(tx, r))
        .filter((s) => !q.category || s.category === q.category);
    });
  }

  get(actor: CatalogueActor, id: string) {
    return audited(this.db, actor, "reply.read", "inbound_reply", id, () => {
      requirePermission(actor, "replies.read");
      return this.detail(this.db.raw, id);
    });
  }

  markRead(actor: CatalogueActor, id: string) {
    return audited(this.db, actor, "reply.mark_read", "inbound_reply", id, () => {
      requirePermission(actor, "replies.triage");
      requireHuman(actor);
      return this.db.transaction((tx) => {
        const r = this.row(tx, id);
        if (r.read_at === null) {
          tx.prepare("UPDATE inbound_reply SET read_at = ? WHERE id = ?").run(
            nowOf(actor).toISOString(),
            id,
          );
        }
        this.audit(tx, actor, "reply.mark_read", id, {});
        return this.detail(tx, id);
      });
    });
  }

  link(actor: CatalogueActor, id: string, raw: unknown) {
    return audited(this.db, actor, "reply.link", "inbound_reply", id, () => {
      requirePermission(actor, "replies.triage");
      requireHuman(actor);
      const { messageId } = parseOrThrow(LinkBody, raw);
      return this.db.transaction((tx) => {
        const r = this.row(tx, id);
        if (r.match_method !== "none")
          throw conflict("reply_already_matched", "This reply is already linked to a message.");
        const m = recipientOfMessage(tx, messageId);
        if (!m || m.sentAt === null)
          throw new CatalogueRefusal(404, "Not found", ["message_not_found"], [], "Not found.");
        tx.prepare(
          `UPDATE inbound_reply SET message_id = ?, account_id = ?, contact_id = ?, match_method = 'manual',
             linked_by = ? WHERE id = ?`,
        ).run(m.messageId, m.accountId, m.contactId, actor.userId, id);
        recordEngagement(
          tx,
          {
            accountId: m.accountId,
            contactId: m.contactId,
            kind: r.auto_submitted === 1 ? "auto_replied" : "replied",
            sourceType: "reply",
            sourceRef: id,
            occurredAt: r.received_at,
          },
          () => nowOf(actor),
        );
        this.audit(tx, actor, "reply.link", id, { message_id: m.messageId });
        return this.detail(tx, id);
      });
    });
  }

  /** Hand classification (`category`), or the assistant's suggestion when no category is given. */
  async classify(actor: CatalogueActor, id: string, raw: unknown) {
    return auditedAsync(this.db, actor, "reply.classify", "inbound_reply", id, async () => {
      requirePermission(actor, "replies.triage");
      requireHuman(actor);
      const { category } = parseOrThrow(ClassifyBody, raw ?? {});
      if (category) {
        return this.db.transaction((tx) => {
          this.row(tx, id);
          tx.prepare(
            `INSERT INTO reply_analysis (id, reply_id, source, category, injection_suspected, set_by, created_at)
             VALUES (?,?, 'operator', ?, 0, ?, ?)`,
          ).run(uuidv7(), id, category, actor.userId, nowOf(actor).toISOString());
          this.classified(tx, actor, id, category, "operator");
          return this.detail(tx, id);
        });
      }
      const r = this.row(this.db.raw, id);
      if (r.hold !== "none")
        throw conflict("reply_held", "This reply is held and is never given to the assistant.");
      if (!r.new_text?.trim())
        throw conflict("reply_empty", "This reply has no new text to classify.");
      const result = await callReplyModel<ReplyClassification>(this.db, this.model, actor, {
        promptName: "reply-classification",
        contextId: `reply:${id}`,
        input: { replyId: id, newText: r.new_text },
      });
      if (!result.ok) {
        throw new CatalogueRefusal(
          503,
          "Assistant unavailable",
          ["ai_unavailable", result.code],
          [],
          result.notice,
        );
      }
      const out = result.data;
      if (out.entityIds.replyId !== id) {
        throw new CatalogueRefusal(
          503,
          "Assistant unavailable",
          ["ai_unavailable", "invalid_output"],
          [],
          "The assistant's answer was about another reply and was rejected.",
        );
      }
      const { kept, dropped } = verifyExtracts(out.extracts, r.new_text);
      return this.db.transaction((tx) => {
        const analysisId = uuidv7();
        const at = nowOf(actor).toISOString();
        tx.prepare(
          `INSERT INTO reply_analysis (id, reply_id, source, category, confidence, rationale, injection_suspected,
             ai_invocation_id, model, prompt_version, dropped_extracts, created_at)
           VALUES (?,?, 'assistant', ?,?,?,?,?,?,?,?,?)`,
        ).run(
          analysisId,
          id,
          out.category,
          out.confidence,
          out.rationale,
          out.injectionSuspected ? 1 : 0,
          result.invocation.id,
          result.invocation.model,
          result.invocation.promptVersion,
          dropped,
          at,
        );
        const insert = tx.prepare(
          `INSERT INTO reply_extract (id, analysis_id, reply_id, kind, text, quote, status)
           VALUES (?,?,?,?,?,?, 'suggested')`,
        );
        for (const e of kept) insert.run(uuidv7(), analysisId, id, e.kind, e.text, e.quote);
        // The assistant never suppresses: a request the rule missed waits for a person (FR-021).
        if (out.category === "unsubscribe_request" && r.unsubscribe_rule === "not_matched") {
          tx.prepare(
            "INSERT OR IGNORE INTO optout_review (id, reply_id, status) VALUES (?,?, 'pending')",
          ).run(uuidv7(), id);
        }
        this.classified(tx, actor, id, out.category, "assistant", {
          extracts: kept.length,
          dropped_extracts: dropped,
          injection_suspected: out.injectionSuspected,
        });
        return this.detail(tx, id);
      });
    });
  }

  private classified(
    tx: Tx,
    actor: CatalogueActor,
    id: string,
    category: string,
    by: "assistant" | "operator",
    extra: Record<string, unknown> = {},
  ) {
    writeOutbox(
      tx,
      {
        type: "reply.classified",
        actor: { id: actor.userId, type: actor.actorType },
        correlation_id: actor.correlationId,
        causation_id: null,
        idempotency_key: null,
        provenance: { source: "engagement" },
        payload: toReplyClassifiedPayload({
          reply_id: id,
          category: category as ReplyClassification["category"],
          by,
        }),
      },
      () => nowOf(actor),
    );
    this.audit(tx, actor, "reply.classify", id, { category, by, ...extra });
  }

  decideOptOut(actor: CatalogueActor, id: string, raw: unknown) {
    return audited(this.db, actor, "reply.optout_review", "inbound_reply", id, () => {
      requirePermission(actor, "replies.triage");
      requireHuman(actor);
      const { decision } = parseOrThrow(OptOutBody, raw);
      return this.db.transaction((tx) => {
        const r = this.row(tx, id);
        const status = this.review(tx, id);
        if (status === null)
          throw new CatalogueRefusal(404, "Not found", ["review_not_found"], [], "Not found.");
        if (status !== "pending")
          throw conflict("review_decided", "This opt-out has already been decided.");
        const at = nowOf(actor).toISOString();
        if (decision === "confirm") {
          if (r.from_hash === "unknown-sender")
            throw conflict("sender_unknown", "The sender's address could not be read.");
          const recipient = r.contact_id ? contactById(tx, r.contact_id) : undefined;
          applyOptOut(
            tx,
            {
              contactId:
                recipient?.emailHash === r.from_hash
                  ? recipient.id
                  : contactIdByEmailHash(tx, r.from_hash),
              emailHash: r.from_hash,
              kind: "unsubscribe",
              source: "reply",
              messageId: r.message_id,
              confirmedByOperator: true,
              correlationId: actor.correlationId,
            },
            () => nowOf(actor),
          );
        }
        tx.prepare(
          "UPDATE optout_review SET status = ?, decided_by = ?, decided_at = ? WHERE reply_id = ?",
        ).run(decision === "confirm" ? "confirmed" : "dismissed", actor.userId, at, id);
        this.audit(tx, actor, "reply.optout_review", id, { decision });
        return this.detail(tx, id);
      });
    });
  }
}
