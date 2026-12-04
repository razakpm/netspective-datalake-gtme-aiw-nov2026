import type { SqliteDatabase } from "@gtm/db";
import { toBuyerStatementConfirmedPayload } from "@gtm/domain";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import { writeOutbox } from "../../platform/events/outbox.js";
import {
  audited,
  CatalogueRefusal,
  guardFreeText,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { recordAudit } from "../audit/index.js";
import { contactById } from "../contacts/index.js";
import { SignalRefusal, type SignalService } from "../signals/index.js";

// Buyer statements from replies (feature 010 US6; spec FR-036 to FR-038). An extract stays a suggestion until a
// person holding `buyer_statements.confirm` decides it, once. Confirming (optionally with edited wording) records
// one feature 003 signal of type `buyer_reply_statement` with evidence status `buyer_confirmed`, the original
// quote as its excerpt, linked to the reply, account and contact. A referral never creates a contact. The
// audit and the event carry identifiers only, never the quote.

const DecisionBody = z
  .object({
    decision: z.enum(["confirm", "reject"]),
    text: z.string().trim().min(3).max(300).optional(),
    reason: z.string().trim().min(3).max(300).optional(),
  })
  .strict();

interface ExtractRow {
  id: string;
  reply_id: string;
  kind: string;
  text: string;
  quote: string;
  status: string;
  confirmed_text: string | null;
  signal_id: string | null;
  decided_by: string | null;
  decided_at: string | null;
}

const view = (e: ExtractRow) => ({
  id: e.id,
  kind: e.kind,
  text: e.text,
  quote: e.quote,
  status: e.status,
  confirmedText: e.confirmed_text,
  signalId: e.signal_id,
  decidedBy: e.decided_by,
  decidedAt: e.decided_at,
});

export class ExtractService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly signals: SignalService,
  ) {}

  decide(actor: CatalogueActor, id: string, raw: unknown) {
    return audited(this.db, actor, "reply_extract.decide", "reply_extract", id, () => {
      requirePermission(actor, "buyer_statements.confirm");
      if (actor.actorType !== "human" || !actor.userId)
        throw new CatalogueRefusal(
          403,
          "Forbidden",
          ["human_required"],
          [],
          "Only a person can do this.",
        );
      const body = parseOrThrow(DecisionBody, raw);
      if (body.text) guardFreeText({ text: body.text });
      if (body.reason) guardFreeText({ reason: body.reason });
      return this.db.transaction((tx) => {
        const e = tx.prepare("SELECT * FROM reply_extract WHERE id = ?").get(id) as
          ExtractRow | undefined;
        if (!e)
          throw new CatalogueRefusal(404, "Not found", ["extract_not_found"], [], "Not found.");
        if (e.status !== "suggested")
          throw new CatalogueRefusal(409, "Conflict", ["extract_decided"], [], "Already decided.");
        const at = nowOf(actor).toISOString();
        if (body.decision === "reject") {
          tx.prepare(
            "UPDATE reply_extract SET status = 'rejected', reason = ?, decided_by = ?, decided_at = ? WHERE id = ?",
          ).run(body.reason ?? null, actor.userId, at, id);
          this.audit(tx, actor, id, { decision: "reject" });
          return view(
            tx.prepare("SELECT * FROM reply_extract WHERE id = ?").get(id) as unknown as ExtractRow,
          );
        }
        const reply = tx
          .prepare("SELECT account_id, contact_id, received_at FROM inbound_reply WHERE id = ?")
          .get(e.reply_id) as
          { account_id: string | null; contact_id: string | null; received_at: string } | undefined;
        if (!reply?.account_id)
          throw new CatalogueRefusal(
            409,
            "Conflict",
            ["reply_unmatched"],
            [],
            "Link the reply to a message before confirming what the buyer said.",
          );
        const contact = reply.contact_id ? contactById(tx, reply.contact_id) : undefined;
        if (contact?.erasedAt)
          throw new CatalogueRefusal(
            409,
            "Conflict",
            ["contact_erased"],
            [],
            "This contact was erased.",
          );
        let signalId: string;
        try {
          signalId = this.signals.recordBuyerConfirmed(
            tx,
            {
              userId: actor.userId,
              actorType: actor.actorType,
              correlationId: actor.correlationId,
              now: () => nowOf(actor),
            },
            {
              accountId: reply.account_id,
              contactId: reply.contact_id ?? undefined,
              observation: body.text ?? e.text,
              excerpt: e.quote,
              sourceRef: `reply:${e.reply_id}:extract:${id}`,
              observedAt: reply.received_at,
            },
          ).signal.id;
        } catch (error) {
          if (error instanceof SignalRefusal)
            throw new CatalogueRefusal(error.status, error.title, error.codes, error.ruleIds);
          throw error;
        }
        tx.prepare(
          `UPDATE reply_extract SET status = 'confirmed', confirmed_text = ?, signal_id = ?, decided_by = ?,
             decided_at = ? WHERE id = ?`,
        ).run(body.text ?? null, signalId, actor.userId, at, id);
        writeOutbox(
          tx,
          {
            type: "buyer_statement.confirmed",
            actor: { id: actor.userId, type: actor.actorType },
            correlation_id: actor.correlationId,
            causation_id: null,
            idempotency_key: `buyer_statement.confirmed:${id}`,
            provenance: { source: "engagement" },
            payload: toBuyerStatementConfirmedPayload({ extract_id: id, signal_id: signalId }),
          },
          () => nowOf(actor),
        );
        this.audit(tx, actor, id, {
          decision: "confirm",
          edited: body.text !== undefined,
          signal_id: signalId,
        });
        return view(
          tx.prepare("SELECT * FROM reply_extract WHERE id = ?").get(id) as unknown as ExtractRow,
        );
      });
    });
  }

  private audit(
    tx: Parameters<typeof recordAudit>[0],
    actor: CatalogueActor,
    id: string,
    after: Record<string, unknown>,
  ) {
    recordAudit(
      tx,
      {
        actorId: actor.userId,
        actorType: actor.actorType,
        action: "reply_extract.decide",
        entityType: "reply_extract",
        entityId: id,
        outcome: "success",
        after,
        correlationId: actor.correlationId,
      },
      () => nowOf(actor),
    );
  }
}
