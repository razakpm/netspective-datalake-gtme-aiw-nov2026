import type { SqliteDatabase } from "@gtm/db";
import type { FastifyInstance } from "fastify";
import type { Authz } from "../../http/authz.js";
import { parseOrThrow } from "../../http/errors.js";
import { catalogueActor, IdParam, mutate } from "../../platform/catalogue-routes.js";
import type { ExtractService } from "./extracts.js";
import type { ReplyService } from "./replies.js";

// Reply inbox routes (feature 010 US3; contract engagement.openapi.yaml). Permissions are checked, and refusals
// audited, in the service; each change takes an Idempotency-Key.

export interface ReplyRouteDeps {
  db: SqliteDatabase;
  replies: ReplyService;
  extracts: ExtractService;
  authz: Authz;
  now?: () => Date;
}

export async function registerReplyRoutes(app: FastifyInstance, deps: ReplyRouteDeps) {
  const { db, replies, authz } = deps;
  const auth = { preHandler: [authz.authenticate] };
  const actor = (r: Parameters<typeof catalogueActor>[0]) => catalogueActor(r, deps.now);

  app.get("/api/v1/replies", auth, async (request) => ({
    items: replies.list(actor(request), request.query),
  }));
  app.get("/api/v1/replies/:id", auth, async (request) => {
    const { id } = parseOrThrow(IdParam, request.params);
    return replies.get(actor(request), id);
  });
  const post = (
    path: string,
    status: number,
    handler: (a: ReturnType<typeof actor>, id: string, body: unknown) => unknown,
  ) =>
    app.post(`/api/v1/replies/:id/${path}`, auth, async (request, reply) => {
      const { id } = parseOrThrow(IdParam, request.params);
      const a = actor(request);
      const r = await mutate(
        db,
        request,
        `POST /replies/${id}/${path}`,
        request.body,
        status,
        deps.now,
        () => handler(a, id, request.body),
      );
      return reply.status(r.status).send(r.body);
    });
  post("read", 200, (a, id) => replies.markRead(a, id));
  post("link", 200, (a, id, body) => replies.link(a, id, body));
  post("analyses", 201, (a, id, body) => replies.classify(a, id, body));
  post("optout-review", 200, (a, id, body) => replies.decideOptOut(a, id, body));
  app.post("/api/v1/reply-extracts/:id/decision", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    const r = await mutate(
      db,
      request,
      `POST /reply-extracts/${id}/decision`,
      request.body,
      200,
      deps.now,
      () => deps.extracts.decide(a, id, request.body),
    );
    return reply.status(r.status).send(r.body);
  });
}
