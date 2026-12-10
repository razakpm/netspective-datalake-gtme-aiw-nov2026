import type { SqliteDatabase, Tx } from "@gtm/db";
import { isExcludedOrgType, isOrgType, parseIcpDefinition, type IcpKey } from "@gtm/domain";
import type { FastifyInstance } from "fastify";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import type { Authz } from "../../http/authz.js";
import { HttpError, parseOrThrow } from "../../http/errors.js";
import { readIdempotencyKey, runIdempotent } from "../../http/idempotency.js";
import { currentClassification } from "../accounts/index.js";
import { recordAudit } from "../audit/index.js";
import { IcpService } from "./assessments.js";

// Feature 002 ICP routes (tasks T092, T094, T095, T098; contract icp.openapi.yaml): deterministic fit
// assessments and their history, versioned ICP definitions with explicit activation, and the exclusion
// override. The rule result is authoritative; a stored AI suggestion is shown beside it, labelled advisory,
// and never changes it. Every write adds a row; nothing rewrites history.

export interface IcpRouteDeps {
  db: SqliteDatabase;
  authz: Authz;
  now?: () => Date;
}

const IcpKeySchema = z.enum(["icp1", "icp2"]);
const IdParam = z.object({ id: z.string().min(1).max(64) });
const AssessBody = z
  .object({ accountId: z.string().min(1).max(64), icp: IcpKeySchema.optional() })
  .strict();
const HistoryQuery = z.object({
  accountId: z.string().min(1).max(64),
  icp: IcpKeySchema.optional(),
});
const DefinitionBody = z
  .object({ icp: IcpKeySchema, rules: z.record(z.string(), z.unknown()) })
  .strict();
const OverrideBody = z
  .object({
    action: z.enum(["grant", "revoke"]),
    rationale: z.string().trim().min(10).max(1000),
  })
  .strict();

interface AssessmentRow {
  id: string;
  account_id: string;
  icp: IcpKey;
  definition_id: string;
  definition_version: number;
  status: string;
  confidence: string;
  basis: string;
  met: string;
  unmet: string;
  missing: string;
  contradictory: string;
  assessed_at: string;
}

interface DefinitionRow {
  id: string;
  icp: IcpKey;
  version: number;
  state: "draft" | "active" | "retired";
  rules: string;
  status_label: string;
  created_by: string | null;
  created_at: string;
  activated_at: string | null;
}

const definitionView = (d: DefinitionRow) => ({
  id: d.id,
  icp: d.icp,
  version: d.version,
  state: d.state,
  statusLabel: d.status_label,
  rules: JSON.parse(d.rules) as unknown,
  ...(d.created_by ? { createdBy: d.created_by } : {}),
  createdAt: d.created_at,
  activatedAt: d.activated_at,
});

/** Criterion labels from the definition the assessment was made under, so a later version cannot relabel it. */
function labelsOf(tx: Tx, definitionId: string): Map<string, string> {
  const row = tx.prepare("SELECT rules FROM icp_definition WHERE id = ?").get(definitionId) as
    { rules: string } | undefined;
  const parsed = row ? parseIcpDefinition(JSON.parse(row.rules)) : null;
  return new Map(parsed?.ok ? parsed.definition.criteria.map((c) => [c.key, c.label]) : []);
}

function basisKind(text: string): "account_classification" | "evidence" | "missing_info" {
  if (/^Organisation type/.test(text)) return "account_classification";
  if (/not known|no evidence or size/.test(text)) return "missing_info";
  return "evidence";
}

export function assessmentView(tx: Tx, a: AssessmentRow) {
  const labels = labelsOf(tx, a.definition_id);
  const criteria = (json: string) =>
    (JSON.parse(json) as string[]).map((key) => ({
      criterionId: key,
      label: labels.get(key) ?? key,
      evidenceIds: [] as string[],
    }));
  const suggestion = tx
    .prepare(
      "SELECT suggested_status, rationale FROM icp_fit_ai_suggestion WHERE assessment_id = ? ORDER BY created_at DESC LIMIT 1",
    )
    .get(a.id) as { suggested_status: string; rationale: string } | undefined;
  return {
    id: a.id,
    accountId: a.account_id,
    icp: a.icp,
    status: a.status,
    confidence: a.confidence,
    basis: (JSON.parse(a.basis) as string[]).map((ref) => ({ kind: basisKind(ref), ref })),
    met: criteria(a.met),
    unmet: criteria(a.unmet),
    missing: JSON.parse(a.missing) as string[],
    contradictory: JSON.parse(a.contradictory) as string[],
    definitionVersion: a.definition_version,
    assessedAt: a.assessed_at,
    // FR-022: advisory only, labelled, never used by eligibility.
    aiSuggestion: suggestion
      ? {
          label: "AI-generated, advisory" as const,
          suggestedStatus: suggestion.suggested_status,
          rationale: suggestion.rationale,
        }
      : null,
  };
}

const ASSESSMENT_COLS =
  "id, account_id, icp, definition_id, definition_version, status, confidence, basis, met, unmet, missing, contradictory, assessed_at";

/** The latest override decision for an account, or null. */
export function latestOverride(tx: Tx, accountId: string) {
  const row = tx
    .prepare(
      "SELECT account_id, action, rationale, decided_by, decided_at FROM exclusion_override WHERE account_id = ? ORDER BY decided_at DESC, rowid DESC LIMIT 1",
    )
    .get(accountId) as
    | {
        account_id: string;
        action: "grant" | "revoke";
        rationale: string;
        decided_by: string;
        decided_at: string;
      }
    | undefined;
  return row
    ? {
        accountId: row.account_id,
        action: row.action,
        rationale: row.rationale,
        decidedBy: row.decided_by,
        decidedAt: row.decided_at,
      }
    : null;
}

export function registerIcpRoutes(app: FastifyInstance, deps: IcpRouteDeps): void {
  const { db, authz } = deps;
  const now = deps.now ?? (() => new Date());
  const service = new IcpService(db);
  const read = [authz.authenticate, authz.requirePermission("icp.read")];
  const assess = [authz.authenticate, authz.requirePermission("icp.assess")];
  const manage = [authz.authenticate, authz.requirePermission("icp.manage")];
  const override = [authz.authenticate, authz.requirePermission("icp.override")];

  const accountExists = (tx: Tx, id: string) => {
    if (!tx.prepare("SELECT 1 AS x FROM account WHERE id = ? AND merged_into IS NULL").get(id))
      throw new HttpError(404, "Account not found");
  };

  // T092: assess under the active definitions; history grows, nothing is rewritten (FR-019 to FR-025).
  app.post("/api/v1/icp-fit-assessments", { preHandler: assess }, async (request, reply) => {
    const body = parseOrThrow(AssessBody, request.body);
    const principal = request.principal!;
    const result = runIdempotent(db, {
      actorId: principal.userId,
      route: "POST /icp-fit-assessments",
      key: readIdempotencyKey(request),
      body,
      successStatus: 201,
      now,
      handler: (tx) => {
        accountExists(tx, body.accountId);
        const done = service.assess(
          tx,
          body.accountId,
          {
            actorId: principal.userId,
            actorType: "human",
            correlationId: request.correlationId || null,
            now,
          },
          body.icp,
        );
        if (done.assessmentIds.length === 0)
          throw new HttpError(409, "No active definition", "Activate an ICP definition first");
        const rows = done.assessmentIds.map(
          (id) =>
            tx
              .prepare(`SELECT ${ASSESSMENT_COLS} FROM icp_fit_assessment WHERE id = ?`)
              .get(id) as unknown as AssessmentRow,
        );
        return { items: rows.map((r) => assessmentView(tx, r)) };
      },
    });
    return reply.status(result.status).send(result.body);
  });

  app.get("/api/v1/icp-fit-assessments", { preHandler: read }, async (request) => {
    const q = parseOrThrow(HistoryQuery, request.query);
    const tx = db.raw;
    const rows = tx
      .prepare(
        `SELECT ${ASSESSMENT_COLS} FROM icp_fit_assessment WHERE account_id = ? ${q.icp ? "AND icp = ?" : ""}
         ORDER BY assessed_at DESC, rowid DESC`,
      )
      .all(...(q.icp ? [q.accountId, q.icp] : [q.accountId])) as unknown as AssessmentRow[];
    return { items: rows.map((r) => assessmentView(tx, r)) };
  });

  app.get("/api/v1/icp-fit-assessments/:id", { preHandler: read }, async (request) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const row = db.raw
      .prepare(`SELECT ${ASSESSMENT_COLS} FROM icp_fit_assessment WHERE id = ?`)
      .get(id) as AssessmentRow | undefined;
    if (!row) throw new HttpError(404, "Assessment not found");
    return assessmentView(db.raw, row);
  });

  // T095: definitions are versioned configuration; an edit is a new draft, activation a separate step.
  app.get("/api/v1/icps", { preHandler: read }, async (request) => {
    const q = parseOrThrow(z.object({ icp: IcpKeySchema.optional() }), request.query);
    const rows = db.raw
      .prepare(
        `SELECT * FROM icp_definition ${q.icp ? "WHERE icp = ?" : ""} ORDER BY icp, version DESC`,
      )
      .all(...(q.icp ? [q.icp] : [])) as unknown as DefinitionRow[];
    return { items: rows.map(definitionView) };
  });

  app.post("/api/v1/icps", { preHandler: manage }, async (request, reply) => {
    const body = parseOrThrow(DefinitionBody, request.body);
    const principal = request.principal!;
    const result = runIdempotent(db, {
      actorId: principal.userId,
      route: "POST /icps",
      key: readIdempotencyKey(request),
      body,
      successStatus: 201,
      now,
      handler: (tx) => {
        // FR-039: a definition that cannot be evaluated is refused on save.
        const parsed = parseIcpDefinition(body.rules);
        if (!parsed.ok)
          throw new HttpError(422, "Definition cannot be evaluated", parsed.issues.join("; "));
        if (parsed.definition.icp !== body.icp)
          throw new HttpError(422, "Definition cannot be evaluated", "rules.icp must match icp");
        const max = tx
          .prepare("SELECT coalesce(max(version), 0) AS v FROM icp_definition WHERE icp = ?")
          .get(body.icp) as { v: number };
        const id = uuidv7();
        const at = now().toISOString();
        tx.prepare(
          `INSERT INTO icp_definition (id, icp, version, state, rules, status_label, created_by, created_at)
           VALUES (?,?,?,'draft',?,'hypothesis',?,?)`,
        ).run(id, body.icp, max.v + 1, JSON.stringify(parsed.definition), principal.userId, at);
        recordAudit(
          tx,
          {
            actorId: principal.userId,
            actorType: "human",
            action: "icp.definition.create",
            entityType: "icp_definition",
            entityId: id,
            outcome: "success",
            after: { icp: body.icp, version: max.v + 1 },
            correlationId: request.correlationId || null,
          },
          now,
        );
        return definitionView(
          tx
            .prepare("SELECT * FROM icp_definition WHERE id = ?")
            .get(id) as unknown as DefinitionRow,
        );
      },
    });
    return reply.status(result.status).send(result.body);
  });

  app.post("/api/v1/icps/:id/activate", { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const principal = request.principal!;
    return db.transaction((tx) => {
      const def = tx.prepare("SELECT * FROM icp_definition WHERE id = ?").get(id) as
        DefinitionRow | undefined;
      if (!def) throw new HttpError(404, "Definition not found");
      if (def.state !== "draft") throw new HttpError(409, "Only a draft version can be activated");
      if (!parseIcpDefinition(JSON.parse(def.rules)).ok)
        throw new HttpError(409, "Definition cannot be evaluated");
      const previous = tx
        .prepare("SELECT id, version FROM icp_definition WHERE icp = ? AND state = 'active'")
        .get(def.icp) as { id: string; version: number } | undefined;
      const at = now().toISOString();
      if (previous)
        tx.prepare("UPDATE icp_definition SET state = 'retired' WHERE id = ?").run(previous.id);
      tx.prepare(
        "UPDATE icp_definition SET state = 'active', activated_by = ?, activated_at = ? WHERE id = ?",
      ).run(principal.userId, at, id);
      recordAudit(
        tx,
        {
          actorId: principal.userId,
          actorType: "human",
          action: "icp.definition.activate",
          entityType: "icp_definition",
          entityId: id,
          outcome: "success",
          before: { active_version: previous?.version ?? null },
          after: { icp: def.icp, active_version: def.version },
          correlationId: request.correlationId || null,
        },
        now,
      );
      return definitionView(
        tx.prepare("SELECT * FROM icp_definition WHERE id = ?").get(id) as unknown as DefinitionRow,
      );
    });
  });

  // T094: only an administrator overrides an exclusion; grant and revoke are both new versions (FR-028/029).
  app.put(
    "/api/v1/accounts/:id/exclusion-override",
    { preHandler: override },
    async (request, reply) => {
      const { id } = parseOrThrow(IdParam, request.params);
      const body = parseOrThrow(OverrideBody, request.body);
      const principal = request.principal!;
      const result = runIdempotent(db, {
        actorId: principal.userId,
        route: `PUT /accounts/${id}/exclusion-override`,
        key: readIdempotencyKey(request),
        body,
        successStatus: 200,
        now,
        handler: (tx) => {
          accountExists(tx, id);
          const { orgType } = currentClassification(tx, id);
          const current = latestOverride(tx, id);
          if (body.action === "grant") {
            if (!(isOrgType(orgType) && isExcludedOrgType(orgType)))
              throw new HttpError(
                409,
                "Not excluded",
                "Only an excluded organisation can be overridden",
              );
            if (current?.action === "grant") throw new HttpError(409, "Override already active");
          } else if (current?.action !== "grant") {
            throw new HttpError(409, "No active override", "There is no override to revoke");
          }
          const at = now().toISOString();
          tx.prepare(
            "INSERT INTO exclusion_override (id, account_id, action, rationale, decided_by, decided_at) VALUES (?,?,?,?,?,?)",
          ).run(uuidv7(), id, body.action, body.rationale, principal.userId, at);
          recordAudit(
            tx,
            {
              actorId: principal.userId,
              actorType: "human",
              action: `icp.override.${body.action}`,
              entityType: "account",
              entityId: id,
              outcome: "success",
              after: { action: body.action },
              correlationId: request.correlationId || null,
            },
            now,
          );
          return latestOverride(tx, id);
        },
      });
      return reply.status(result.status).send(result.body);
    },
  );
}
