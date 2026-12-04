import type { ReplyDraft } from "@gtm/ai-contracts";
import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  checkContent,
  checkMessage,
  guardValue,
  normaliseForCompare,
  renderMessage,
  textHash,
  toReplySentPayload,
  type Finding,
  type Parts,
  type Statement,
} from "@gtm/domain";
import { emailErrorClass, type EmailProvider } from "@gtm/providers";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import { writeOutbox } from "../../platform/events/outbox.js";
import {
  audited,
  auditedAsync,
  CatalogueRefusal,
  holds,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { getAccount } from "../accounts/index.js";
import { recordAudit } from "../audit/index.js";
import {
  recipientAddress,
  recipientOfMessage,
  replyContactability,
  replySender,
  unsubscribeUrlsFor,
} from "../campaigns/index.js";
import { usableClaimRecords } from "../claims/index.js";
import { checkContextFor } from "../content/index.js";
import type { JobService } from "../jobs/index.js";
import type { ConsentReader } from "../offers/index.js";
import { callReplyModel, type ReplyModelDeps } from "./classify.js";

// Reply drafts (feature 010 US5; research R-12; spec FR-029 to FR-035). A draft is offered only for a matched,
// not-held reply whose current category is interested, question, not now or wrong person. Every version runs
// feature 009's content checks with the account name; an assistant draft keeps a fact only when it is one of the
// supplied usable claims, word for word. An approval covers one exact version (by text hash) and needs the
// restricted `replies.approve`; a holder writing by hand approves by sending. Sending re-checks the contact,
// renders the 009 footer with the recipient's existing unsubscribe link, answers in the thread, and goes through
// one compare-and-set so it happens once. AI and system actors can do none of this. The audit carries no body.

export const REPLY_SEND_QUEUE = "reply.send";
const DRAFTABLE = new Set(["interested", "question", "not_now", "wrong_person"]);

const StatementBody = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
    kind: z.enum(["substantive", "fact", "framing", "question", "cta"]),
    text: z.string().trim().min(1).max(600),
    claimId: z.string().min(1).max(100).optional(),
    claimVersionNo: z.number().int().min(1).optional(),
  })
  .strict()
  .refine((s) => s.kind !== "fact" || s.claimId !== undefined, {
    message: "a fact needs a claimId",
    path: ["claimId"],
  });
const Statements = z
  .array(StatementBody)
  .min(1)
  .max(20)
  .refine((l) => new Set(l.map((s) => s.id)).size === l.length, {
    message: "statement ids must be unique",
  });
const CreateBody = z.object({ statements: Statements.optional() }).strict();
const SaveBody = z.object({ statements: Statements, lockNo: z.number().int().min(1) }).strict();
const ApproveBody = z.object({ versionNo: z.number().int().min(1) }).strict();

interface DraftRow {
  id: string;
  reply_id: string;
  current_version_no: number;
  state: string;
  retry_after: string | null;
  lock_no: number;
  created_by: string;
}
interface VersionRow {
  version_no: number;
  statements_json: string;
  text_hash: string;
  findings_json: string;
  source: "human" | "assistant";
  created_by: string;
  created_at: string;
}

const refuse = (status: number, code: string, detail: string, title = "Refused") =>
  new CatalogueRefusal(status, title, [code], [], detail);

function requireHuman(actor: CatalogueActor) {
  if (actor.actorType !== "human" || !actor.userId)
    throw refuse(403, "human_required", "Only a person can do this.", "Forbidden");
}

export interface DraftDeps {
  model: ReplyModelDeps;
  provider: EmailProvider;
  consent: ConsentReader;
  jobs: JobService;
  email: { unsubscribeKey: string; publicBaseUrl: string };
}

export class DraftService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly deps: DraftDeps,
  ) {}

  // ---- reads ----

  private row(tx: Tx, id: string): DraftRow {
    const d = tx.prepare("SELECT * FROM reply_draft WHERE id = ?").get(id) as DraftRow | undefined;
    if (!d) throw refuse(404, "draft_not_found", "Not found.", "Not found");
    return d;
  }

  private versions(tx: Tx, id: string): VersionRow[] {
    return tx
      .prepare("SELECT * FROM reply_draft_version WHERE draft_id = ? ORDER BY version_no")
      .all(id) as unknown as VersionRow[];
  }

  private approvalOf(tx: Tx, d: DraftRow) {
    return tx
      .prepare("SELECT * FROM reply_approval WHERE draft_id = ? ORDER BY version_no DESC LIMIT 1")
      .get(d.id) as
      | { version_no: number; text_hash: string; approver_id: string; approved_at: string }
      | undefined;
  }

  /** True when an approval covers the exact current version. */
  private covered(tx: Tx, d: DraftRow): boolean {
    const a = this.approvalOf(tx, d);
    const v = this.versions(tx, d.id).find((x) => x.version_no === d.current_version_no);
    return Boolean(a && v && a.version_no === v.version_no && a.text_hash === v.text_hash);
  }

  view(tx: Tx, id: string) {
    const d = this.row(tx, id);
    const approval = this.approvalOf(tx, d);
    return {
      id: d.id,
      replyId: d.reply_id,
      state: d.state,
      currentVersionNo: d.current_version_no,
      lockNo: d.lock_no,
      versions: this.versions(tx, id).map((v) => ({
        versionNo: v.version_no,
        statements: JSON.parse(v.statements_json) as Statement[],
        textHash: v.text_hash,
        findings: JSON.parse(v.findings_json) as Finding[],
        source: v.source,
        createdBy: v.created_by,
        createdAt: v.created_at,
      })),
      approval: approval
        ? {
            versionNo: approval.version_no,
            approverId: approval.approver_id,
            approvedAt: approval.approved_at,
          }
        : null,
      covered: this.covered(tx, d),
      sends: (
        tx
          .prepare(
            "SELECT attempt_no, outcome, error_code FROM reply_send WHERE draft_id = ? ORDER BY rowid",
          )
          .all(id) as { attempt_no: number; outcome: string; error_code: string | null }[]
      ).map((s) => ({ attemptNo: s.attempt_no, outcome: s.outcome, errorCode: s.error_code })),
      refusal: null as string | null,
    };
  }

  get(actor: CatalogueActor, id: string) {
    return audited(this.db, actor, "reply_draft.read", "reply_draft", id, () => {
      requirePermission(actor, "replies.read");
      return this.view(this.db.raw, id);
    });
  }

  // ---- drafting ----

  /** The reply a draft may answer, or a refusal (FR-029). */
  private draftable(tx: Tx, replyId: string) {
    const r = tx
      .prepare("SELECT id, message_id, account_id, hold FROM inbound_reply WHERE id = ?")
      .get(replyId) as
      | { id: string; message_id: string | null; account_id: string | null; hold: string }
      | undefined;
    if (!r) throw refuse(404, "reply_not_found", "Not found.", "Not found");
    const analyses = tx
      .prepare(
        "SELECT source, category FROM reply_analysis WHERE reply_id = ? ORDER BY created_at, rowid",
      )
      .all(replyId) as { source: string; category: string }[];
    const pick = (s: string) => [...analyses].reverse().find((a) => a.source === s)?.category;
    const category = pick("operator") ?? pick("assistant") ?? null;
    if (
      r.hold !== "none" ||
      !r.message_id ||
      !r.account_id ||
      !category ||
      !DRAFTABLE.has(category)
    )
      throw refuse(
        409,
        "draft_not_allowed",
        "A draft is offered only for a matched, readable reply that is interested, a question, not now or the wrong person.",
      );
    if (
      tx
        .prepare(
          "SELECT 1 FROM reply_draft WHERE reply_id = ? AND state NOT IN ('sent','cancelled')",
        )
        .get(replyId)
    )
      throw refuse(409, "draft_exists", "This reply already has an open draft.");
    return { ...r, message_id: r.message_id, account_id: r.account_id };
  }

  /** Runs feature 009's content checks over a version, with the account name for personal lines. */
  private findings(tx: Tx, accountId: string, statements: Statement[], now: Date) {
    const parts: Parts = { core: statements, persona: [], account: [] };
    const name = getAccount(tx, accountId)?.name;
    const result = checkContent(parts, checkContextFor(tx, parts, now, true, name ? [name] : []));
    // A reply answers a person: it need not point at an offer, so only blocking findings of substance count.
    const findings = result.findings.filter((f) => f.code !== "no_substantive_before_cta");
    return { findings, blocking: findings.some((f) => f.severity === "blocking"), parts };
  }

  private addVersion(
    tx: Tx,
    actor: CatalogueActor,
    draftId: string,
    versionNo: number,
    accountId: string,
    statements: Statement[],
    ai: { invocationId: string; model: string } | null,
  ) {
    const now = nowOf(actor);
    const { findings, blocking, parts } = this.findings(tx, accountId, statements, now);
    tx.prepare(
      `INSERT INTO reply_draft_version (id, draft_id, version_no, statements_json, text_hash, findings_json, source,
         ai_invocation_id, model, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      uuidv7(),
      draftId,
      versionNo,
      JSON.stringify(statements),
      textHash(parts),
      JSON.stringify(findings),
      ai ? "assistant" : "human",
      ai?.invocationId ?? null,
      ai?.model ?? null,
      actor.userId,
      now.toISOString(),
    );
    return { blocking, findings: findings.length };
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
        entityType: "reply_draft",
        entityId: id,
        outcome: "success",
        after,
        correlationId: actor.correlationId,
      },
      () => nowOf(actor),
    );
  }

  async create(actor: CatalogueActor, replyId: string, raw: unknown) {
    return auditedAsync(
      this.db,
      actor,
      "reply_draft.create",
      "inbound_reply",
      replyId,
      async () => {
        requirePermission(actor, "replies.triage");
        requireHuman(actor);
        const body = parseOrThrow(CreateBody, raw ?? {});
        const reply = this.draftable(this.db.raw, replyId);
        let statements: Statement[];
        let ai: { invocationId: string; model: string } | null = null;
        let dropped = 0;
        if (body.statements) {
          statements = body.statements as Statement[];
        } else {
          const now = nowOf(actor);
          const claims = usableClaimRecords(this.db.raw, now.toISOString()).slice(0, 50);
          const text = (
            this.db.raw.prepare("SELECT new_text FROM inbound_reply WHERE id = ?").get(replyId) as {
              new_text: string | null;
            }
          ).new_text;
          const result = await callReplyModel<ReplyDraft>(this.db, this.deps.model, actor, {
            promptName: "reply-draft",
            contextId: `reply-draft:${replyId}`,
            input: { replyId, newText: text ?? "" },
            claims: claims.map((c) => ({ id: c.id, text: c.text })),
          });
          if (!result.ok)
            throw new CatalogueRefusal(
              503,
              "No draft",
              ["ai_unavailable", result.code],
              [],
              result.notice,
            );
          if (
            result.data.entityIds.replyId !== replyId ||
            guardValue(result.data).decision !== "allow"
          )
            throw new CatalogueRefusal(
              503,
              "No draft",
              ["ai_unavailable", "invalid_output"],
              [],
              "The assistant's answer was not usable.",
            );
          const byId = new Map(claims.map((c) => [c.id, c]));
          statements = result.data.statements.flatMap((s): Statement[] => {
            if (s.kind !== "fact") return [{ id: s.ref, kind: s.kind, text: s.text }];
            const claim = s.claimId ? byId.get(s.claimId) : undefined;
            if (!claim || normaliseForCompare(claim.text) !== normaliseForCompare(s.text)) {
              dropped++;
              return [];
            }
            return [
              {
                id: s.ref,
                kind: "fact",
                text: s.text,
                claimId: claim.id,
                claimVersionNo: claim.versionNo,
              },
            ];
          });
          if (statements.length === 0)
            throw new CatalogueRefusal(
              503,
              "No draft",
              ["ai_unavailable", "invalid_output"],
              [],
              "Nothing in the assistant's draft could be kept.",
            );
          ai = { invocationId: result.invocation.id, model: result.invocation.model };
        }
        return this.db.transaction((tx) => {
          const r = this.draftable(tx, replyId);
          const id = uuidv7();
          const at = nowOf(actor).toISOString();
          tx.prepare(
            `INSERT INTO reply_draft (id, reply_id, current_version_no, state, lock_no, created_by, created_at, updated_at)
           VALUES (?,?,1, 'draft', 1, ?,?,?)`,
          ).run(id, replyId, actor.userId, at, at);
          const v = this.addVersion(tx, actor, id, 1, r.account_id, statements, ai);
          if (v.blocking)
            tx.prepare("UPDATE reply_draft SET state = 'blocked' WHERE id = ?").run(id);
          this.audit(tx, actor, "reply_draft.create", id, {
            reply_id: replyId,
            source: ai ? "assistant" : "human",
            findings: v.findings,
            dropped_statements: dropped,
          });
          void reply;
          return this.view(tx, id);
        });
      },
    );
  }

  save(actor: CatalogueActor, id: string, raw: unknown) {
    return audited(this.db, actor, "reply_draft.save", "reply_draft", id, () => {
      requirePermission(actor, "replies.triage");
      requireHuman(actor);
      const body = parseOrThrow(SaveBody, raw);
      return this.db.transaction((tx) => {
        const d = this.row(tx, id);
        if (!["draft", "blocked", "approved"].includes(d.state))
          throw refuse(409, "draft_not_editable", "This draft can no longer be changed.");
        if (body.lockNo !== d.lock_no)
          throw refuse(409, "stale_version", "Someone changed this draft. Reload and try again.");
        const accountId = (
          tx.prepare("SELECT account_id FROM inbound_reply WHERE id = ?").get(d.reply_id) as {
            account_id: string;
          }
        ).account_id;
        const next = d.current_version_no + 1;
        const v = this.addVersion(
          tx,
          actor,
          id,
          next,
          accountId,
          body.statements as Statement[],
          null,
        );
        // Any approval stops covering the draft: it covered the earlier text.
        tx.prepare(
          "UPDATE reply_draft SET current_version_no = ?, state = ?, lock_no = lock_no + 1, updated_at = ? WHERE id = ?",
        ).run(next, v.blocking ? "blocked" : "draft", nowOf(actor).toISOString(), id);
        this.audit(tx, actor, "reply_draft.save", id, { version_no: next, findings: v.findings });
        return this.view(tx, id);
      });
    });
  }

  private approveIn(tx: Tx, actor: CatalogueActor, d: DraftRow) {
    const v = this.versions(tx, d.id).find((x) => x.version_no === d.current_version_no)!;
    tx.prepare(
      `INSERT INTO reply_approval (id, draft_id, version_no, text_hash, approver_id, approved_at)
       VALUES (?,?,?,?,?,?)`,
    ).run(uuidv7(), d.id, v.version_no, v.text_hash, actor.userId, nowOf(actor).toISOString());
    tx.prepare(
      "UPDATE reply_draft SET state = 'approved', lock_no = lock_no + 1, updated_at = ? WHERE id = ?",
    ).run(nowOf(actor).toISOString(), d.id);
    this.audit(tx, actor, "reply_draft.approve", d.id, { version_no: v.version_no });
  }

  approve(actor: CatalogueActor, id: string, raw: unknown) {
    return audited(this.db, actor, "reply_draft.approve", "reply_draft", id, () => {
      requirePermission(actor, "replies.approve");
      requireHuman(actor);
      const { versionNo } = parseOrThrow(ApproveBody, raw);
      return this.db.transaction((tx) => {
        const d = this.row(tx, id);
        if (d.state === "blocked")
          throw refuse(409, "blocking_findings", "Resolve the blocking findings before approving.");
        if (d.state !== "draft")
          throw refuse(409, "draft_not_editable", "This draft is not waiting for approval.");
        if (versionNo !== d.current_version_no)
          throw refuse(409, "stale_version", "The draft changed. Review the current version.");
        this.approveIn(tx, actor, d);
        return this.view(tx, id);
      });
    });
  }

  cancel(actor: CatalogueActor, id: string) {
    return audited(this.db, actor, "reply_draft.cancel", "reply_draft", id, () => {
      requirePermission(actor, "replies.triage");
      requireHuman(actor);
      return this.db.transaction((tx) => {
        const d = this.row(tx, id);
        if (!["draft", "blocked", "approved"].includes(d.state))
          throw refuse(409, "draft_not_editable", "This draft has started sending or is finished.");
        tx.prepare(
          "UPDATE reply_draft SET state = 'cancelled', lock_no = lock_no + 1, updated_at = ? WHERE id = ?",
        ).run(nowOf(actor).toISOString(), id);
        this.audit(tx, actor, "reply_draft.cancel", id, {});
        return this.view(tx, id);
      });
    });
  }

  // ---- sending ----

  /** Send the approved version once (FR-031 to FR-035). A holder writing by hand approves by sending. */
  async send(actor: CatalogueActor, id: string) {
    return auditedAsync(this.db, actor, "reply_draft.send", "reply_draft", id, async () => {
      requirePermission(actor, "replies.approve");
      requireHuman(actor);
      this.db.transaction((tx) => {
        const d = this.row(tx, id);
        if (d.state === "draft" && !this.covered(tx, d)) {
          const v = this.versions(tx, d.id).find((x) => x.version_no === d.current_version_no)!;
          if (
            v.source !== "human" ||
            v.created_by !== actor.userId ||
            !holds(actor, "replies.approve")
          )
            throw refuse(409, "approval_required", "The current version needs an approval.");
          this.approveIn(tx, actor, d);
        }
      });
      await this.attempt(id, actor);
      return this.view(this.db.raw, id);
    });
  }

  /** The `reply.send` job: one more attempt after a retryable error. */
  async retry(id: string): Promise<void> {
    await this.attempt(id, null);
  }

  private async attempt(id: string, actor: CatalogueActor | null) {
    const now = () => (actor ? nowOf(actor) : new Date());
    const prepared = this.db.transaction((tx) => {
      const d = this.row(tx, id);
      if (d.state === "sent" || d.state === "sending" || d.state === "unconfirmed") return null; // Sending twice, or concurrently, sends once.
      if (d.state === "blocked")
        throw refuse(409, "blocking_findings", "Resolve the blocking findings first.");
      if (d.state !== "approved" || !this.covered(tx, d))
        throw refuse(409, "approval_required", "The current version needs an approval.");
      if (d.retry_after && d.retry_after > now().toISOString()) return null;
      const reply = tx
        .prepare(
          "SELECT message_id, account_id, contact_id, message_id_header FROM inbound_reply WHERE id = ?",
        )
        .get(d.reply_id) as {
        message_id: string;
        account_id: string;
        contact_id: string;
        message_id_header: string | null;
      };
      const reasons = replyContactability(tx, this.deps.consent, {
        accountId: reply.account_id,
        contactId: reply.contact_id,
      });
      if (reasons.length > 0)
        throw new CatalogueRefusal(
          409,
          "Refused",
          ["contact_not_contactable", ...reasons],
          [],
          `This contact may not be contacted: ${reasons.join(", ")}.`,
        );
      const sender = replySender(tx);
      if (!sender?.verified)
        throw refuse(409, "sender_not_verified", "The sender identity is not verified yet.");
      const original = recipientOfMessage(tx, reply.message_id)!;
      const to = recipientAddress(tx, reply.message_id);
      if (!to) throw refuse(409, "contact_not_contactable", "The contact has no address.");
      const version = this.versions(tx, id).find((v) => v.version_no === d.current_version_no)!;
      const urls = unsubscribeUrlsFor(original.recipientId, this.deps.email);
      const rendered = renderMessage({
        subject: `Re: ${original.subject.replace(/^(re:\s*)+/i, "")}`,
        parts: {
          core: JSON.parse(version.statements_json) as Statement[],
          persona: [],
          account: [],
        },
        personal: [],
        identity: sender.facts,
        unsubscribeUrl: urls.visible,
        oneClickUrl: urls.oneClick,
        reason: "you wrote to us.",
      });
      const thread = [original.threadRef, reply.message_id_header].filter((x): x is string =>
        Boolean(x),
      );
      const headers = {
        ...rendered.headers,
        ...(reply.message_id_header ? { "In-Reply-To": reply.message_id_header } : {}),
        ...(thread.length ? { References: thread.join(" ") } : {}),
      };
      const checks = checkMessage(
        { ...rendered, headers },
        sender.facts,
        { maxLinks: sender.maxLinks },
        urls.visible,
        { genuineReply: true },
      );
      if (checks.length > 0)
        throw new CatalogueRefusal(
          422,
          "Refused",
          ["blocking_findings", ...checks.map((c) => c.code)],
          [],
          "The rendered reply failed the message checks.",
        );
      // One compare-and-set: only one caller moves the draft to sending.
      const changed = tx
        .prepare(
          "UPDATE reply_draft SET state = 'sending', updated_at = ? WHERE id = ? AND state = 'approved'",
        )
        .run(now().toISOString(), id).changes;
      if (changed !== 1) return null;
      const attemptNo =
        (
          tx
            .prepare("SELECT count(*) n FROM reply_send WHERE draft_id = ? AND version_no = ?")
            .get(id, version.version_no) as { n: number }
        ).n + 1;
      return {
        draft: d,
        versionNo: version.version_no,
        attemptNo,
        started: now().toISOString(),
        request: {
          from: rendered.from,
          replyTo: rendered.replyTo,
          to,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          headers,
          tags: { reply_draft_id: id },
          correlationId: actor?.correlationId ?? null,
        },
      };
    });
    if (!prepared) return;
    const result = await this.deps.provider.send(prepared.request);
    this.db.transaction((tx) => {
      const finished = now().toISOString();
      const record = (
        outcome: "sent" | "retryable" | "permanent" | "ambiguous",
        providerId: string | null,
        threadRef: string | null,
        code: string | null,
      ) =>
        tx
          .prepare(
            `INSERT INTO reply_send (id, draft_id, version_no, attempt_no, outcome, provider, provider_message_id,
               thread_ref, error_code, started_at, finished_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          )
          .run(
            uuidv7(),
            id,
            prepared.versionNo,
            prepared.attemptNo,
            outcome,
            this.deps.provider.name,
            providerId,
            threadRef,
            code,
            prepared.started,
            finished,
          );
      const state = (s: string, retryAfter: string | null = null) =>
        tx
          .prepare(
            "UPDATE reply_draft SET state = ?, retry_after = ?, lock_no = lock_no + 1, updated_at = ? WHERE id = ?",
          )
          .run(s, retryAfter, finished, id);
      const audit = (after: Record<string, unknown>) =>
        recordAudit(
          tx,
          {
            actorId: actor?.userId ?? null,
            actorType: actor?.actorType ?? "system",
            action: "reply_draft.send",
            entityType: "reply_draft",
            entityId: id,
            outcome: "success",
            after: { attempt_no: prepared.attemptNo, ...after },
            correlationId: actor?.correlationId ?? null,
          },
          now,
        );
      if (result.ok) {
        record("sent", result.value.providerMessageId, result.value.messageIdHeader ?? null, null);
        state("sent");
        writeOutbox(
          tx,
          {
            type: "reply.sent",
            actor: { id: actor?.userId ?? null, type: actor?.actorType ?? "system" },
            correlation_id: actor?.correlationId ?? null,
            causation_id: null,
            idempotency_key: `reply.sent:${id}`,
            provenance: { source: "engagement" },
            payload: toReplySentPayload({ reply_id: prepared.draft.reply_id, draft_id: id }),
          },
          now,
        );
        audit({ outcome: "sent" });
        return;
      }
      const cls = emailErrorClass(result.error);
      if (cls === "retryable" && prepared.attemptNo < 3) {
        record("retryable", null, null, result.error.code);
        const at = new Date(Date.parse(finished) + 60_000 * prepared.attemptNo);
        state("approved", at.toISOString());
        audit({ outcome: "retryable", code: result.error.code });
        this.retryLater = { id, at, attempt: prepared.attemptNo };
        return;
      }
      if (cls === "ambiguous") {
        // It may have gone out: never retried.
        record("ambiguous", null, null, result.error.code);
        state("unconfirmed");
        audit({ outcome: "ambiguous", code: result.error.code });
        return;
      }
      record("permanent", null, null, result.error.code);
      state("failed");
      audit({ outcome: "permanent", code: result.error.code });
    });
    if (this.retryLater) {
      const r = this.retryLater;
      this.retryLater = null;
      this.deps.jobs.enqueue({
        queue: REPLY_SEND_QUEUE,
        idempotencyKey: `${r.id}:${r.attempt}`,
        payload: { draftId: r.id },
        scheduledBy: "reply_draft.send",
        runAt: r.at,
      });
    }
  }

  private retryLater: { id: string; at: Date; attempt: number } | null = null;
}
