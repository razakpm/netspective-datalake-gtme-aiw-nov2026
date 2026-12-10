import type { SqliteDatabase } from "@gtm/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Authz } from "../../http/authz.js";
import { parseOrThrow } from "../../http/errors.js";

// GET /api/v1/ai-invocations (task T134, spec FR-040, FR-041; contracts/ai-invocations.openapi.yaml).
// Read-only metadata of every model call; the table holds no prompt, output or reasoning text, so none can be
// returned. Requires ai_invocations.read.

const QuerySchema = z.object({
  contextType: z.string().max(64).optional(),
  contextId: z.string().max(200).optional(),
  accountId: z.string().max(200).optional(),
  outcome: z.string().max(64).optional(),
  correlationId: z.string().max(64).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  cursor: z
    .string()
    .regex(/^\d{1,15}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

interface Row {
  seq: number;
  id: string;
  occurred_at: string;
  provider: string;
  model: string;
  task: string;
  prompt_version_id: string;
  schema_version: string;
  context_type: string;
  context_id: string | null;
  account_id: string | null;
  attempt: number;
  input_tokens: number;
  output_tokens: number;
  cost_micros: number;
  latency_ms: number;
  validation_result: string;
  outcome: string;
  refusal_rule_ids: string;
  correlation_id: string | null;
  actor_id: string | null;
  actor_type: string;
}

export function registerAiInvocationRoutes(
  app: FastifyInstance,
  deps: { db: SqliteDatabase; authz: Authz },
): void {
  app.get(
    "/api/v1/ai-invocations",
    { preHandler: [deps.authz.authenticate, deps.authz.requirePermission("ai_invocations.read")] },
    async (request) => {
      const q = parseOrThrow(QuerySchema, request.query);
      const rows = deps.db.raw
        .prepare(
          `SELECT rowid AS seq, id, occurred_at, provider, model, task, prompt_version_id, schema_version,
             context_type, context_id, account_id, attempt, input_tokens, output_tokens, cost_micros, latency_ms,
             validation_result, outcome, refusal_rule_ids, correlation_id, actor_id, actor_type
           FROM ai_invocation
           WHERE (?1 IS NULL OR context_type = ?1)
             AND (?2 IS NULL OR context_id = ?2)
             AND (?3 IS NULL OR account_id = ?3)
             AND (?4 IS NULL OR outcome = ?4)
             AND (?5 IS NULL OR correlation_id = ?5)
             AND (?6 IS NULL OR occurred_at >= ?6)
             AND (?7 IS NULL OR occurred_at < ?7)
             AND (?8 IS NULL OR rowid < ?8)
           ORDER BY rowid DESC LIMIT ?9`,
        )
        .all(
          q.contextType ?? null,
          q.contextId ?? null,
          q.accountId ?? null,
          q.outcome ?? null,
          q.correlationId ?? null,
          q.from ? new Date(q.from).toISOString() : null,
          q.to ? new Date(q.to).toISOString() : null,
          q.cursor ? Number(q.cursor) : null,
          q.limit + 1,
        ) as unknown as Row[];
      const page = rows.slice(0, q.limit);
      return {
        items: page.map((r) => ({
          id: r.id,
          occurredAt: r.occurred_at,
          provider: r.provider,
          model: r.model,
          task: r.task,
          promptVersionId: r.prompt_version_id,
          schemaVersion: r.schema_version,
          contextType: r.context_type,
          contextId: r.context_id,
          accountId: r.account_id,
          attempt: r.attempt,
          inputTokens: r.input_tokens,
          outputTokens: r.output_tokens,
          costMicros: r.cost_micros,
          latencyMs: r.latency_ms,
          validationResult: r.validation_result,
          outcome: r.outcome,
          refusalRuleIds: JSON.parse(r.refusal_rule_ids) as string[],
          correlationId: r.correlation_id,
          actorId: r.actor_id,
          actorType: r.actor_type,
        })),
        nextCursor: rows.length > q.limit ? String(page[page.length - 1]!.seq) : null,
      };
    },
  );
}
