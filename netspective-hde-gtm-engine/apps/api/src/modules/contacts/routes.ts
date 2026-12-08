import type { SqliteDatabase, Tx } from "@gtm/db";
import type { FastifyInstance } from "fastify";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import type { Authz } from "../../http/authz.js";
import { HttpError, parseOrThrow } from "../../http/errors.js";
import { readIdempotencyKey, runIdempotent } from "../../http/idempotency.js";
import { recordAudit } from "../audit/index.js";
import { checkSuppression } from "./suppression.js";

// Contact list, stakeholder roles and evidence routes (feature 002 contract contacts.openapi.yaml, served for the
// operator interface in feature 013). The rule that confirming an economic buyer or authority needs linked
// buyer_confirmed evidence is enforced by the database triggers; this layer turns the refusal into a 422.

export interface ContactRouteDeps {
  db: SqliteDatabase;
  authz: Authz;
  now?: () => Date;
}

const ROLES = [
  "operational_user",
  "onboarding_data_quality_lead",
  "integration_lead",
  "data_engineering_lead",
  "interoperability_director",
  "data_operations_director",
  "data_governance_lead",
  "privacy_compliance_lead",
  "cmio",
  "cdo",
  "ai_governance_lead",
  "cio",
  "cfo",
  "executive_director",
  "state_program_director",
  "procurement_contact",
  "economic_buyer",
  "champion",
  "technical_evaluator",
  "unknown",
] as const;
const Role = z.enum(ROLES);

const ListQuery = z.object({
  accountId: z.string().max(64).optional(),
  q: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
const IdParam = z.object({ id: z.string().min(1).max(64) });
const RolesBody = z
  .object({
    roleInferred: Role.nullable().optional(),
    roleConfirmed: Role.nullable().optional(),
    authorityStatus: z.enum(["unconfirmed", "confirmed"]).optional(),
    evidenceIds: z.array(z.string().max(64)).max(20).optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, "At least one field is required");
const EvidenceBody = z
  .object({
    accountId: z.string().min(1).max(64),
    contactId: z.string().max(64).optional(),
    topic: z.enum([
      "sender_onboarding_friction",
      "ig_change_friction",
      "stalled_ai_pilot",
      "demonstrated_data_problem",
      "generic_ai_interest",
      "mid_size_judgement",
      "economic_buyer_confirmation",
      "other",
    ]),
    what: z.string().min(3).max(500),
    whereRef: z.string().max(500),
    observedAt: z.string().datetime(),
    status: z.enum([
      "observed",
      "buyer_confirmed",
      "derived_interpretation",
      "ai_hypothesis",
      "unverified_assumption",
      "contradictory",
    ]),
  })
  .strict();

interface RelRow {
  id: string;
  account_id: string;
  contact_id: string;
  title_stated: string | null;
  department: string | null;
  role_inferred: string | null;
  role_confirmed: string | null;
  authority_status: "unconfirmed" | "confirmed";
  started_at: string;
  ended_at: string | null;
  end_reason: string | null;
}

function relationshipOf(tx: Tx, r: RelRow) {
  const evidenceIds = (
    tx
      .prepare(
        "SELECT evidence_id FROM relationship_evidence WHERE relationship_id = ? ORDER BY evidence_id",
      )
      .all(r.id) as { evidence_id: string }[]
  ).map((e) => e.evidence_id);
  return {
    id: r.id,
    accountId: r.account_id,
    contactId: r.contact_id,
    titleStated: r.title_stated ?? "",
    ...(r.department ? { department: r.department } : {}),
    roleInferred: r.role_inferred,
    roleConfirmed: r.role_confirmed,
    authorityStatus: r.authority_status,
    evidenceIds,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    endReason: r.end_reason,
  };
}

const REL_COLS =
  "id, account_id, contact_id, title_stated, department, role_inferred, role_confirmed, authority_status, started_at, ended_at, end_reason";

export function registerContactRoutes(app: FastifyInstance, deps: ContactRouteDeps): void {
  const { db, authz } = deps;
  const now = deps.now ?? (() => new Date());
  const read = [authz.authenticate, authz.requirePermission("contacts.read")];
  const editRoles = [authz.authenticate, authz.requirePermission("stakeholders.edit")];
  const record = [authz.authenticate, authz.requirePermission("evidence.record")];

  app.get("/api/v1/contacts", { preHandler: read }, async (request) => {
    const q = parseOrThrow(ListQuery, request.query);
    const tx = db.raw;
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (q.accountId) {
      where.push(
        "c.id IN (SELECT contact_id FROM account_contact_relationship WHERE account_id = ? AND ended_at IS NULL)",
      );
      args.push(q.accountId);
    }
    if (q.q) {
      where.push("(c.full_name LIKE ? OR c.business_email LIKE ?)");
      args.push(`%${q.q}%`, `%${q.q}%`);
    }
    const rows = tx
      .prepare(
        `SELECT c.id, c.full_name, c.business_email, c.email_hash, c.erased_at FROM contact c
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY c.created_at, c.id LIMIT ?`,
      )
      .all(...args, q.limit) as {
      id: string;
      full_name: string | null;
      business_email: string | null;
      email_hash: string | null;
      erased_at: string | null;
    }[];
    const items = rows.map((c) => {
      const rels = tx
        .prepare(
          `SELECT ${REL_COLS} FROM account_contact_relationship WHERE contact_id = ?
           ${q.accountId ? "AND account_id = ?" : ""} ORDER BY started_at, id`,
        )
        .all(...(q.accountId ? [c.id, q.accountId] : [c.id])) as unknown as RelRow[];
      const erased = c.erased_at !== null;
      return {
        id: c.id,
        fullName: erased ? null : c.full_name,
        businessEmail: erased ? null : c.business_email,
        erased,
        suppressed: checkSuppression(tx, { contactId: c.id, emailHash: c.email_hash }).suppressed,
        relationships: rels.map((r) => relationshipOf(tx, r)),
      };
    });
    return { items, nextCursor: null };
  });

  app.put("/api/v1/relationships/:id/roles", { preHandler: editRoles }, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const body = parseOrThrow(RolesBody, request.body);
    const key = readIdempotencyKey(request);
    const principal = request.principal!;
    const result = runIdempotent(db, {
      actorId: principal.userId,
      route: `PUT /relationships/${id}/roles`,
      key,
      body,
      successStatus: 200,
      now,
      handler: (tx) => {
        const before = tx
          .prepare(`SELECT ${REL_COLS} FROM account_contact_relationship WHERE id = ?`)
          .get(id) as RelRow | undefined;
        if (!before) throw new HttpError(404, "Relationship not found");
        const stamp = now().toISOString();
        for (const evidenceId of body.evidenceIds ?? []) {
          const exists = tx
            .prepare("SELECT 1 AS x FROM evidence_reference WHERE id = ? AND account_id = ?")
            .get(evidenceId, before.account_id);
          if (!exists)
            throw new HttpError(
              400,
              "Unknown evidence",
              `Evidence ${evidenceId} is not recorded for this account`,
            );
          tx.prepare(
            `INSERT OR IGNORE INTO relationship_evidence (relationship_id, evidence_id, purpose, linked_by, linked_at)
             VALUES (?,?,?,?,?)`,
          ).run(id, evidenceId, "role_confirmation", principal.userId, stamp);
        }
        const next = {
          role_inferred: body.roleInferred === undefined ? before.role_inferred : body.roleInferred,
          role_confirmed:
            body.roleConfirmed === undefined ? before.role_confirmed : body.roleConfirmed,
          authority_status: body.authorityStatus ?? before.authority_status,
        };
        try {
          tx.prepare(
            "UPDATE account_contact_relationship SET role_inferred = ?, role_confirmed = ?, authority_status = ? WHERE id = ?",
          ).run(next.role_inferred, next.role_confirmed, next.authority_status, id);
        } catch (e) {
          if (e instanceof Error && /requires linked buyer_confirmed evidence/.test(e.message)) {
            throw new HttpError(
              422,
              "Evidence required",
              "Confirming an economic buyer or authority needs linked buyer_confirmed evidence",
            );
          }
          throw e;
        }
        recordAudit(
          tx,
          {
            actorId: principal.userId,
            actorType: "human",
            action: "relationship.roles",
            entityType: "account_contact_relationship",
            entityId: id,
            outcome: "success",
            before: {
              roleInferred: before.role_inferred,
              roleConfirmed: before.role_confirmed,
              authorityStatus: before.authority_status,
            },
            after: {
              roleInferred: next.role_inferred,
              roleConfirmed: next.role_confirmed,
              authorityStatus: next.authority_status,
            },
            correlationId: request.correlationId || null,
          },
          now,
        );
        const after = tx
          .prepare(`SELECT ${REL_COLS} FROM account_contact_relationship WHERE id = ?`)
          .get(id) as unknown as RelRow;
        return relationshipOf(tx, after);
      },
    });
    return reply.status(result.status).send(result.body);
  });

  app.post("/api/v1/evidence", { preHandler: record }, async (request, reply) => {
    const body = parseOrThrow(EvidenceBody, request.body);
    const key = readIdempotencyKey(request);
    const principal = request.principal!;
    const result = runIdempotent(db, {
      actorId: principal.userId,
      route: "POST /evidence",
      key,
      body,
      successStatus: 201,
      now,
      handler: (tx) => {
        if (!tx.prepare("SELECT 1 AS x FROM account WHERE id = ?").get(body.accountId)) {
          throw new HttpError(400, "Unknown account");
        }
        if (
          body.contactId &&
          !tx.prepare("SELECT 1 AS x FROM contact WHERE id = ?").get(body.contactId)
        ) {
          throw new HttpError(400, "Unknown contact");
        }
        const id = uuidv7();
        const stamp = now().toISOString();
        tx.prepare(
          `INSERT INTO evidence_reference (id, account_id, contact_id, topic, what, where_ref, observed_at, recorded_by, recorded_at, status)
           VALUES (?,?,?,?,?,?,?,?,?,?)`,
        ).run(
          id,
          body.accountId,
          body.contactId ?? null,
          body.topic,
          body.what,
          body.whereRef,
          body.observedAt,
          principal.userId,
          stamp,
          body.status,
        );
        recordAudit(
          tx,
          {
            actorId: principal.userId,
            actorType: "human",
            action: "evidence.record",
            entityType: "evidence_reference",
            entityId: id,
            outcome: "success",
            after: { topic: body.topic, status: body.status },
            correlationId: request.correlationId || null,
          },
          now,
        );
        return { id, ...body, recordedBy: principal.userId, recordedAt: stamp };
      },
    });
    return reply.status(result.status).send(result.body);
  });
}
