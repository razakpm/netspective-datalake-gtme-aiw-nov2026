import type { SqliteDatabase } from "@gtm/db";
import type { FastifyInstance } from "fastify";
import type { Authz } from "../../http/authz.js";
import { parseOrThrow } from "../../http/errors.js";
import { catalogueActor, IdParam, mutate } from "../../platform/catalogue-routes.js";
import type { CrmSync } from "./crm-sync.js";
import type { OutcomeService } from "./outcomes.js";
import type { PipelineService } from "./pipeline.js";
import type { PipelineReader } from "./pipeline-read.js";

// Pipeline routes (feature 012; contract pipeline.openapi.yaml). Permissions are checked, and refusals audited, in
// the services; each change takes an Idempotency-Key. The commercial value is removed from every response and
// export for a caller without `opportunities.value.read`.
export interface PipelineRouteDeps {
  db: SqliteDatabase;
  pipeline: PipelineService;
  outcomes: OutcomeService;
  crm: CrmSync;
  reader: PipelineReader;
  authz: Authz;
  now?: () => Date;
}

type Req = Parameters<typeof catalogueActor>[0] & {
  params: unknown;
  body: unknown;
  query: unknown;
};
type Reply = {
  status: (n: number) => { send: (b: unknown) => unknown };
  header: (k: string, v: string) => { send: (b: unknown) => unknown };
};

export function registerPipelineRoutes(app: FastifyInstance, deps: PipelineRouteDeps) {
  const { db, pipeline, outcomes, reader, crm } = deps;
  const auth = { preHandler: [deps.authz.authenticate] };
  const actor = (r: Parameters<typeof catalogueActor>[0]) => catalogueActor(r, deps.now);

  app.get("/api/v1/opportunities", auth, async (request: Req, reply: Reply) => {
    const r = reader.list(actor(request), request.query);
    if ("csv" in r) return reply.header("content-type", "text/csv; charset=utf-8").send(r.csv);
    return r;
  });
  app.post("/api/v1/opportunities", auth, async (request: Req, reply: Reply) => {
    const a = actor(request);
    const r = await mutate(db, request, "POST /opportunities", request.body, 201, deps.now, () =>
      pipeline.open(a, request.body),
    );
    return reply.status(r.status).send(r.body);
  });
  app.get("/api/v1/opportunities/:id", auth, async (request: Req) => {
    const { id } = parseOrThrow(IdParam, request.params);
    return reader.get(actor(request), id);
  });
  app.post("/api/v1/opportunities/:id/stage", auth, async (request: Req, reply: Reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    const r = await mutate(
      db,
      request,
      `POST /opportunities/${id}/stage`,
      request.body,
      200,
      deps.now,
      () => pipeline.move(a, id, request.body),
    );
    return reply.status(r.status).send(r.body);
  });
  app.post("/api/v1/opportunities/:id/value", auth, async (request: Req, reply: Reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    const r = await mutate(
      db,
      request,
      `POST /opportunities/${id}/value`,
      request.body,
      201,
      deps.now,
      () => pipeline.recordValue(a, id, request.body),
    );
    return reply.status(r.status).send(r.body);
  });
  app.post("/api/v1/opportunities/:id/outcomes", auth, async (request: Req, reply: Reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    const r = await mutate(
      db,
      request,
      `POST /opportunities/${id}/outcomes`,
      request.body,
      201,
      deps.now,
      () => outcomes.correct(a, id, request.body),
    );
    return reply.status(r.status).send(r.body);
  });
  app.post("/api/v1/opportunities/:id/feedback", auth, async (request: Req, reply: Reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    const r = await mutate(
      db,
      request,
      `POST /opportunities/${id}/feedback`,
      request.body,
      201,
      deps.now,
      () => outcomes.recordFeedback(a, id, request.body),
    );
    return reply.status(r.status).send(r.body);
  });
  app.get("/api/v1/crm/pushes", auth, async (request: Req) =>
    crm.list(actor(request), request.query),
  );
  app.post("/api/v1/crm/pushes/:id/retry", auth, async (request: Req, reply: Reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    const r = await mutate(
      db,
      request,
      `POST /crm/pushes/${id}/retry`,
      request.body ?? {},
      200,
      deps.now,
      () => crm.retry(a, id),
    );
    return reply.status(r.status).send(r.body);
  });
}
