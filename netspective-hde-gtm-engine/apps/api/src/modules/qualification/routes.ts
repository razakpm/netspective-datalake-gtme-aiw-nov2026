import type { SqliteDatabase } from "@gtm/db";
import type { FastifyInstance } from "fastify";
import type { Authz } from "../../http/authz.js";
import { parseOrThrow } from "../../http/errors.js";
import { catalogueActor, IdParam, mutate } from "../../platform/catalogue-routes.js";
import type { EvidenceService } from "./evidence.js";
import type { FactService } from "./facts.js";
import type { OutcomeService } from "./outcome.js";
import type { QualificationReader } from "./read.js";
import type { RuleService } from "./rules.js";
import type { ScopingService } from "./scoping.js";
import type { QualificationService } from "./service.js";
import type { AssistantService } from "./assistant.js";

// Qualification routes (feature 008; contract qualification.openapi.yaml). Permissions are checked, and
// refusals audited, in the services. Nothing here sends a message to anyone.

export interface QualificationRouteDeps {
  db: SqliteDatabase;
  qualifications: QualificationService;
  evidence: EvidenceService;
  facts: FactService;
  reader: QualificationReader;
  outcomes: OutcomeService;
  scoping: ScopingService;
  rules: RuleService;
  assistant?: AssistantService | undefined;
  authz: Authz;
  now?: () => Date;
}

export function registerQualificationRoutes(
  app: FastifyInstance,
  deps: QualificationRouteDeps,
): void {
  const { db, qualifications, evidence, facts, reader, outcomes, scoping, rules, authz } = deps;
  const auth = { preHandler: [authz.authenticate] };
  const actor = (r: Parameters<typeof catalogueActor>[0]) => catalogueActor(r, deps.now);
  const run = async <T>(
    request: Parameters<typeof catalogueActor>[0],
    reply: { status(code: number): { send(body: unknown): unknown } },
    route: string,
    body: unknown,
    status: number,
    handler: () => T,
  ) => {
    const result = await mutate(db, request, route, body, status, deps.now, handler);
    return reply.status(result.status).send(result.body);
  };

  app.get("/api/v1/qualifications", auth, async (request) => ({
    items: reader.list(actor(request), request.query),
  }));
  app.post("/api/v1/qualifications", auth, async (request, reply) => {
    const a = actor(request);
    return run(request, reply, "POST /qualifications", request.body, 201, () => {
      const q = qualifications.open(a, request.body);
      return reader.detail(a, q.id);
    });
  });
  app.get("/api/v1/qualifications/:id", auth, async (request) =>
    reader.detail(actor(request), parseOrThrow(IdParam, request.params).id),
  );
  app.post("/api/v1/qualifications/:id/problem-statements", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    return run(
      request,
      reply,
      `POST /qualifications/${id}/problem-statements`,
      request.body,
      201,
      () => {
        const row = qualifications.addProblemStatement(a, id, request.body);
        return {
          id: row.id,
          revisionNo: row.revisionNo,
          statement: row.statement,
          hypothesisId: row.hypothesisId,
          findingId: row.findingId,
          recordedAt: row.recordedAt,
        };
      },
    );
  });
  app.post("/api/v1/qualifications/:id/evidence", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    return run(request, reply, `POST /qualifications/${id}/evidence`, request.body, 201, () =>
      evidence.add(a, id, request.body),
    );
  });
  app.post("/api/v1/qualification-evidence/:id/flags", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    return run(request, reply, `POST /qualification-evidence/${id}/flags`, request.body, 201, () =>
      evidence.flag(a, id, request.body),
    );
  });
  app.put("/api/v1/qualification-facts/:id", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    return run(request, reply, `PUT /qualification-facts/${id}`, request.body, 200, () =>
      facts.record(a, id, request.body),
    );
  });
  app.patch("/api/v1/qualification-facts/:id/confirm", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    return run(request, reply, `PATCH /qualification-facts/${id}/confirm`, request.body, 200, () =>
      facts.confirm(a, id, request.body),
    );
  });
  app.post("/api/v1/qualifications/:id/outcomes", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    return run(request, reply, `POST /qualifications/${id}/outcomes`, request.body, 201, () =>
      outcomes.record(a, id, request.body),
    );
  });
  app.post("/api/v1/qualifications/:id/scoping-calls", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    return run(request, reply, `POST /qualifications/${id}/scoping-calls`, request.body, 201, () =>
      scoping.recordCall(a, id, request.body),
    );
  });
  app.get("/api/v1/scoping-calls/due", auth, async (request) => ({
    targetBusinessDays: scoping.targetBusinessDays,
    approachingDays: scoping.approachingDays,
    items: scoping.due(actor(request)),
  }));

  app.get("/api/v1/sql-answer", auth, async (request) =>
    rules.answerForOffer(actor(request), request.query),
  );
  app.get("/api/v1/sql-rules", auth, async (request) => ({ items: rules.list(actor(request)) }));
  app.post("/api/v1/sql-rules", auth, async (request, reply) => {
    const a = actor(request);
    return run(request, reply, "POST /sql-rules", request.body, 201, () =>
      rules.propose(a, request.body),
    );
  });
  app.post("/api/v1/sql-rules/:id/approve", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    return run(request, reply, `POST /sql-rules/${id}/approve`, {}, 200, () =>
      rules.approve(a, id),
    );
  });

  // The assistant routes exist only when the assistant is composed (it is off by default).
  const assistant = deps.assistant;
  app.post("/api/v1/qualification-assessments", auth, async (request, reply) => {
    const a = actor(request);
    if (!assistant) return reply.status(503).send(unavailable());
    const result = await mutate(
      db,
      request,
      "POST /qualification-assessments",
      request.body,
      201,
      deps.now,
      () => assistant.request(a, request.body),
    );
    return reply.status(result.status).send(result.body);
  });
  app.get("/api/v1/qualifications/:id/assessments", auth, async (request) => {
    const { id } = parseOrThrow(IdParam, request.params);
    return { items: assistant ? assistant.list(actor(request), id) : [] };
  });
  app.post("/api/v1/qualification-assessments/:id/accept", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    if (!assistant) return reply.status(503).send(unavailable());
    return run(
      request,
      reply,
      `POST /qualification-assessments/${id}/accept`,
      request.body,
      200,
      () => {
        const { qualificationId } = assistant.accept(a, id, request.body);
        return reader.detail(a, qualificationId);
      },
    );
  });
  app.post("/api/v1/qualification-assessments/:id/dismiss", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    if (!assistant) return reply.status(503).send(unavailable());
    return run(request, reply, `POST /qualification-assessments/${id}/dismiss`, {}, 200, () =>
      assistant.dismiss(a, id),
    );
  });
}

const unavailable = () => ({
  type: "about:blank",
  title: "No draft",
  status: 503,
  detail: "The assistant is switched off.",
  codes: ["ai_unavailable"],
});
