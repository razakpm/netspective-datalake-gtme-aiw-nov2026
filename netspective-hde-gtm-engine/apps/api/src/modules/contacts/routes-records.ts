import type { SqliteDatabase, Tx } from "@gtm/db";
import { keyedEmailHash } from "@gtm/domain";
import type { FastifyInstance } from "fastify";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import type { Authz } from "../../http/authz.js";
import { HttpError, parseOrThrow } from "../../http/errors.js";
import { readIdempotencyKey, runIdempotent } from "../../http/idempotency.js";
import {
  applyImportInTx,
  dryRunImport,
  parseOrReject,
  sha256,
  type ImportLimits,
} from "../../platform/imports/service.js";
import { recordAudit } from "../audit/index.js";
import { CONTACT_CSV, makeContactRowProcessor } from "./import.js";
import { REL_COLS, relationshipOf, type RelRow } from "./relationship-view.js";
import { insertSuppression } from "./repository.js";
import { checkSuppression } from "./suppression.js";

// Feature 002 contact records (tasks T090, T091, T096, T097; contracts contacts.openapi.yaml and
// suppressions.openapi.yaml): contact import, the contact detail, relationship ending, erasure on request,
// and suppression add / lift / history with the single eligibility answer. Suppression and erasure records
// are append-only; nothing here deletes a row.

export interface ContactRecordDeps {
  db: SqliteDatabase;
  authz: Authz;
  hashKey: string;
  limits: ImportLimits;
  now?: () => Date;
}

const IdParam = z.object({ id: z.string().min(1).max(64) });
const Reason = z.object({ reason: z.string().trim().min(3).max(500) }).strict();
const EndBody = z
  .object({
    endedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();
const SuppressionBody = z
  .object({
    scope: z.enum(["contact", "account"]),
    contactId: z.string().min(1).max(64).optional(),
    accountId: z.string().min(1).max(64).optional(),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();
const HistoryQuery = z
  .object({ contactId: z.string().max(64).optional(), accountId: z.string().max(64).optional() })
  .refine(
    (q) => (q.contactId ? 1 : 0) + (q.accountId ? 1 : 0) === 1,
    "Give contactId or accountId",
  );

interface SuppressionRow {
  id: string;
  scope: "contact" | "account";
  contact_id: string | null;
  account_id: string | null;
  email_hash: string | null;
  action: "add" | "lift" | "erase_marker";
  reason: string;
  recorded_by: string;
  recorded_at: string;
}

const suppressionView = (r: SuppressionRow) => ({
  id: r.id,
  scope: r.scope,
  contactId: r.contact_id,
  accountId: r.account_id,
  action: r.action,
  reason: r.reason,
  recordedBy: r.recorded_by,
  recordedAt: r.recorded_at,
});

interface ContactRecord {
  id: string;
  full_name: string | null;
  business_email: string | null;
  email_hash: string | null;
  profile_url: string | null;
  erased_at: string | null;
}

function contactOrThrow(tx: Tx, id: string): ContactRecord {
  const c = tx
    .prepare(
      "SELECT id, full_name, business_email, email_hash, profile_url, erased_at FROM contact WHERE id = ?",
    )
    .get(id) as ContactRecord | undefined;
  if (!c) throw new HttpError(404, "Contact not found");
  return c;
}

/** The contact as the contract shows it; personal fields are null once erased. */
function contactView(tx: Tx, c: ContactRecord, opts: { history?: boolean } = {}) {
  const erased = c.erased_at !== null;
  const sources = tx
    .prepare(
      "SELECT source, basis, documented_origin, recorded_at FROM contact_source WHERE contact_id = ? ORDER BY recorded_at DESC, rowid DESC",
    )
    .all(c.id) as {
    source: string;
    basis: string;
    documented_origin: string;
    recorded_at: string;
  }[];
  const src = (s: (typeof sources)[number]) => ({
    source: s.source,
    basis: s.basis,
    documentedOrigin: s.documented_origin,
    recordedAt: s.recorded_at,
  });
  const rels = tx
    .prepare(
      `SELECT ${REL_COLS} FROM account_contact_relationship WHERE contact_id = ? ORDER BY started_at, id`,
    )
    .all(c.id) as unknown as RelRow[];
  const latest = sources[0];
  return {
    id: c.id,
    fullName: erased ? null : c.full_name,
    businessEmail: erased ? null : c.business_email,
    profileUrl: erased ? null : c.profile_url,
    erased,
    suppressed: contactEligibility(tx, c.id).suppressed,
    ...(latest ? { source: src(latest) } : {}),
    ...(opts.history ? { sourceHistory: sources.map(src) } : {}),
    relationships: rels.map((r) => relationshipOf(tx, r)),
  };
}
const activeAccounts = (tx: Tx, contactId: string) =>
  (
    tx
      .prepare(
        "SELECT DISTINCT account_id FROM account_contact_relationship WHERE contact_id = ? AND ended_at IS NULL ORDER BY account_id",
      )
      .all(contactId) as { account_id: string }[]
  ).map((r) => r.account_id);

/** The single eligibility answer for a contact (FR-044): erased, then contact scope, then any of its accounts. */
export function contactEligibility(tx: Tx, contactId: string) {
  const c = contactOrThrow(tx, contactId);
  if (c.erased_at !== null)
    return { contactId, suppressed: true, scope: "erased" as const, reason: "erased on request" };
  const own = checkSuppression(tx, { contactId, emailHash: c.email_hash });
  const reasonOf = (sql: string, ...args: string[]) =>
    (tx.prepare(sql).get(...args) as { reason: string } | undefined)?.reason ?? null;
  if (own.suppressed) {
    const reason = reasonOf(
      `SELECT reason FROM suppression_record WHERE scope = 'contact' AND action IN ('add','erase_marker')
         AND (contact_id = ? OR email_hash = ?) ORDER BY recorded_at DESC, id DESC LIMIT 1`,
      contactId,
      c.email_hash ?? "",
    );
    return { contactId, suppressed: true, scope: "contact" as const, reason };
  }
  for (const accountId of activeAccounts(tx, contactId)) {
    if (checkSuppression(tx, { accountId }).suppressed) {
      const reason = reasonOf(
        `SELECT reason FROM suppression_record WHERE scope = 'account' AND action = 'add' AND account_id = ?
         ORDER BY recorded_at DESC, id DESC LIMIT 1`,
        accountId,
      );
      return { contactId, suppressed: true, scope: "account" as const, reason };
    }
  }
  return { contactId, suppressed: false, scope: null, reason: null };
}

export function registerContactRecordRoutes(app: FastifyInstance, deps: ContactRecordDeps): void {
  const { db, authz, limits } = deps;
  const now = deps.now ?? (() => new Date());
  const read = [authz.authenticate, authz.requirePermission("contacts.read")];
  const importer = [authz.authenticate, authz.requirePermission("contacts.import")];
  const edit = [authz.authenticate, authz.requirePermission("contacts.edit")];
  const erase = [authz.authenticate, authz.requirePermission("contacts.erase")];
  const lift = [authz.authenticate, authz.requirePermission("suppressions.lift")];
  const processRow = makeContactRowProcessor({ hashKey: deps.hashKey });

  if (!app.hasContentTypeParser("text/csv")) {
    app.addContentTypeParser(
      "text/csv",
      { parseAs: "string", bodyLimit: limits.maxBytes + 1024 },
      (_req, body, done) => done(null, body),
    );
  }

  // Contact import (T090). The PHI guard runs per row inside the import, as for organisations (FR-018).
  app.post(
    "/api/v1/contacts/import",
    { preHandler: importer, bodyLimit: limits.maxBytes + 1024, config: { skipPhiGuard: true } },
    async (request, reply) => {
      const query = parseOrThrow(
        z.object({ dry_run: z.enum(["true", "false"]).optional() }),
        request.query,
      );
      if (typeof request.body !== "string")
        throw new HttpError(415, "Unsupported media type", "Send the file as text/csv");
      const text = request.body;
      const rows = parseOrReject(text, CONTACT_CSV, limits);
      const principal = request.principal!;
      const input = {
        kind: "contacts" as const,
        text,
        rows,
        process: processRow,
        ctx: { actorId: principal.userId, correlationId: request.correlationId || null, now },
      };
      if (query.dry_run === "true") return reply.status(200).send(dryRunImport(db, input));
      const result = runIdempotent(db, {
        actorId: principal.userId,
        route: "POST /contacts/import",
        key: readIdempotencyKey(request),
        body: { sha256: sha256(text) },
        successStatus: 201,
        now,
        handler: (tx) => applyImportInTx(tx, input),
      });
      return reply.status(result.status).send(result.body);
    },
  );

  // Contact detail with source history and relationships (contract getContact).
  app.get("/api/v1/contacts/:id", { preHandler: read }, async (request) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const tx = db.raw;
    return contactView(tx, contactOrThrow(tx, id), { history: true });
  });

  // Relationship end (T096, FR-016): a date and reason, the row kept as history.
  app.post("/api/v1/relationships/:id/end", { preHandler: edit }, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const body = parseOrThrow(EndBody, request.body);
    const principal = request.principal!;
    const result = runIdempotent(db, {
      actorId: principal.userId,
      route: `POST /relationships/${id}/end`,
      key: readIdempotencyKey(request),
      body,
      successStatus: 200,
      now,
      handler: (tx) => {
        const rel = tx
          .prepare(
            "SELECT id, account_id, contact_id, started_at, ended_at FROM account_contact_relationship WHERE id = ?",
          )
          .get(id) as
          | {
              id: string;
              account_id: string;
              contact_id: string;
              started_at: string;
              ended_at: string | null;
            }
          | undefined;
        if (!rel) throw new HttpError(404, "Relationship not found");
        if (rel.ended_at !== null) throw new HttpError(409, "Relationship already ended");
        if (body.endedAt < rel.started_at.slice(0, 10))
          throw new HttpError(400, "Invalid date", "The end date is before the relationship began");
        tx.prepare(
          "UPDATE account_contact_relationship SET ended_at = ?, end_reason = ? WHERE id = ?",
        ).run(body.endedAt, body.reason, id);
        recordAudit(
          tx,
          {
            actorId: principal.userId,
            actorType: "human",
            action: "relationship.end",
            entityType: "account_contact_relationship",
            entityId: id,
            outcome: "success",
            after: { ended_at: body.endedAt },
            correlationId: request.correlationId || null,
          },
          now,
        );
        return relationshipOf(
          tx,
          tx
            .prepare(`SELECT ${REL_COLS} FROM account_contact_relationship WHERE id = ?`)
            .get(id) as unknown as RelRow,
        );
      },
    });
    return reply.status(result.status).send(result.body);
  });

  // Erasure on request (T097, FR-049): personal details removed, a keyed-hash marker kept that blocks a
  // later import of the same email. The audit event holds no erased detail.
  app.delete("/api/v1/contacts/:id", { preHandler: erase }, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const body = parseOrThrow(Reason, request.body);
    const principal = request.principal!;
    db.transaction((tx) => {
      const c = contactOrThrow(tx, id);
      if (c.erased_at !== null) throw new HttpError(409, "Contact already erased");
      const hash =
        c.email_hash ?? (c.business_email ? keyedEmailHash(c.business_email, deps.hashKey) : null);
      const at = now().toISOString();
      insertSuppression(tx, {
        id: uuidv7(),
        scope: "contact",
        contactId: id,
        accountId: null,
        emailHash: hash,
        action: "erase_marker",
        reason: body.reason,
        recordedBy: principal.userId,
        recordedAt: at,
      });
      tx.prepare(
        `UPDATE contact SET full_name = NULL, business_email = NULL, email_hash = NULL, profile_url = NULL,
           erased_at = ?, updated_at = ? WHERE id = ?`,
      ).run(at, at, id);
      tx.prepare(
        "UPDATE account_contact_relationship SET title_stated = NULL, department = NULL WHERE contact_id = ?",
      ).run(id);
      recordAudit(
        tx,
        {
          actorId: principal.userId,
          actorType: "human",
          action: "contact.erase",
          entityType: "contact",
          entityId: id,
          outcome: "success",
          after: { erased: true },
          correlationId: request.correlationId || null,
        },
        now,
      );
    });
    return reply.status(204).send();
  });

  // Suppression add (T091, FR-041): any signed-in person, effective immediately.
  app.post("/api/v1/suppressions", { preHandler: [authz.authenticate] }, async (request, reply) => {
    const body = parseOrThrow(SuppressionBody, request.body);
    const principal = request.principal!;
    const result = runIdempotent(db, {
      actorId: principal.userId,
      route: "POST /suppressions",
      key: readIdempotencyKey(request),
      body,
      successStatus: 201,
      now,
      handler: (tx) => {
        let contactId: string | null = null;
        let accountId: string | null = null;
        let emailHash: string | null = null;
        if (body.scope === "contact") {
          if (!body.contactId) throw new HttpError(400, "contactId is required");
          const c = contactOrThrow(tx, body.contactId);
          contactId = c.id;
          emailHash = c.email_hash;
        } else {
          if (!body.accountId) throw new HttpError(400, "accountId is required");
          if (!tx.prepare("SELECT 1 AS x FROM account WHERE id = ?").get(body.accountId))
            throw new HttpError(404, "Account not found");
          accountId = body.accountId;
        }
        const id = uuidv7();
        const at = now().toISOString();
        insertSuppression(tx, {
          id,
          scope: body.scope,
          contactId,
          accountId,
          emailHash,
          action: "add",
          reason: body.reason,
          recordedBy: principal.userId,
          recordedAt: at,
        });
        recordAudit(
          tx,
          {
            actorId: principal.userId,
            actorType: "human",
            action: "suppression.add",
            entityType: "suppression",
            entityId: id,
            outcome: "success",
            after: { scope: body.scope },
            correlationId: request.correlationId || null,
          },
          now,
        );
        return suppressionView(
          tx
            .prepare("SELECT * FROM suppression_record WHERE id = ?")
            .get(id) as unknown as SuppressionRow,
        );
      },
    });
    return reply.status(result.status).send(result.body);
  });

  app.get("/api/v1/suppressions", { preHandler: read }, async (request) => {
    const q = parseOrThrow(HistoryQuery, request.query);
    const tx = db.raw;
    let rows: SuppressionRow[];
    if (q.contactId) {
      const c = contactOrThrow(tx, q.contactId);
      rows = tx
        .prepare(
          `SELECT * FROM suppression_record WHERE scope = 'contact' AND (contact_id = ? OR (? IS NOT NULL AND email_hash = ?))
           ORDER BY recorded_at DESC, id DESC`,
        )
        .all(c.id, c.email_hash, c.email_hash) as unknown as SuppressionRow[];
    } else {
      rows = tx
        .prepare(
          "SELECT * FROM suppression_record WHERE scope = 'account' AND account_id = ? ORDER BY recorded_at DESC, id DESC",
        )
        .all(q.accountId as string) as unknown as SuppressionRow[];
    }
    return { items: rows.map(suppressionView) };
  });

  // Lift (T091, FR-045): administrators only, with a reason; both records stay in history.
  app.post("/api/v1/suppressions/:id/lift", { preHandler: lift }, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const body = parseOrThrow(Reason, request.body);
    const principal = request.principal!;
    const result = runIdempotent(db, {
      actorId: principal.userId,
      route: `POST /suppressions/${id}/lift`,
      key: readIdempotencyKey(request),
      body,
      successStatus: 201,
      now,
      handler: (tx) => {
        const original = tx.prepare("SELECT * FROM suppression_record WHERE id = ?").get(id) as
          SuppressionRow | undefined;
        if (!original) throw new HttpError(404, "Suppression not found");
        if (original.action === "erase_marker")
          throw new HttpError(409, "Cannot lift", "An erasure marker cannot be lifted");
        if (original.action !== "add")
          throw new HttpError(409, "Cannot lift", "Only an added suppression can be lifted");
        // Only the record currently in effect for its subject can be lifted.
        const latest = tx
          .prepare(
            `SELECT id, action FROM suppression_record WHERE scope = ?
               AND ((? IS NOT NULL AND contact_id = ?) OR (? IS NULL AND ? IS NOT NULL AND contact_id IS NULL AND email_hash = ?)
                    OR (? IS NOT NULL AND account_id = ?))
             ORDER BY recorded_at DESC, id DESC LIMIT 1`,
          )
          .get(
            original.scope,
            original.contact_id,
            original.contact_id,
            original.contact_id,
            original.email_hash,
            original.email_hash,
            original.account_id,
            original.account_id,
          ) as { id: string; action: string } | undefined;
        if (!latest || latest.id !== original.id)
          throw new HttpError(
            409,
            "Cannot lift",
            "This suppression is no longer the one in effect",
          );
        const liftId = uuidv7();
        insertSuppression(tx, {
          id: liftId,
          scope: original.scope,
          contactId: original.contact_id,
          accountId: original.account_id,
          emailHash: original.email_hash,
          action: "lift",
          reason: body.reason,
          recordedBy: principal.userId,
          recordedAt: now().toISOString(),
        });
        recordAudit(
          tx,
          {
            actorId: principal.userId,
            actorType: "human",
            action: "suppression.lift",
            entityType: "suppression",
            entityId: liftId,
            outcome: "success",
            before: { suppression_id: id },
            after: { scope: original.scope },
            correlationId: request.correlationId || null,
          },
          now,
        );
        return suppressionView(
          tx
            .prepare("SELECT * FROM suppression_record WHERE id = ?")
            .get(liftId) as unknown as SuppressionRow,
        );
      },
    });
    return reply.status(result.status).send(result.body);
  });

  app.get("/api/v1/contacts/:id/eligibility", { preHandler: read }, async (request) => {
    const { id } = parseOrThrow(IdParam, request.params);
    return contactEligibility(db.raw, id);
  });
}
