import type { SqliteDatabase } from "@gtm/db";
import type { FastifyInstance } from "fastify";
import type { Authz } from "../../http/authz.js";
import { parseOrThrow } from "../../http/errors.js";
import { catalogueActor, IdParam, mutate } from "../../platform/catalogue-routes.js";
import type { DraftService } from "./drafts.js";

// Reply draft routes (feature 010 US5; contract engagement.openapi.yaml). Permissions are checked, and refusals
// audited, in the service; each change takes an Idempotency-Key.
export interface DraftRouteDeps {
  db: SqliteDatabase;
  drafts: DraftService;
  authz: Authz;
  now?: () => Date;
}

export function registerDraftRoutes(app: FastifyInstance, deps: DraftRouteDeps) {
  const { db, drafts } = deps;
  const auth = { preHandler: [deps.authz.authenticate] };
  const actor = (r: Parameters<typeof catalogueActor>[0]) => catalogueActor(r, deps.now);
  const write =
    (
      route: (id: string) => string,
      status: number,
      run: (a: ReturnType<typeof actor>, id: string, body: unknown) => unknown,
    ) =>
    async (
      request: Parameters<typeof catalogueActor>[0] & { params: unknown; body: unknown },
      reply: { status: (n: number) => { send: (b: unknown) => unknown } },
    ) => {
      const { id } = parseOrThrow(IdParam, request.params);
      const a = actor(request);
      const r = await mutate(db, request, route(id), request.body, status, deps.now, () =>
        run(a, id, request.body),
      );
      return reply.status(r.status).send(r.body);
    };
  app.post(
    "/api/v1/replies/:id/drafts",
    auth,
    write(
      (id) => `POST /replies/${id}/drafts`,
      201,
      (a, id, body) => drafts.create(a, id, body),
    ),
  );
  app.get("/api/v1/reply-drafts/:id", auth, async (request) => {
    const { id } = parseOrThrow(IdParam, request.params);
    return drafts.get(actor(request), id);
  });
  app.put(
    "/api/v1/reply-drafts/:id",
    auth,
    write(
      (id) => `PUT /reply-drafts/${id}`,
      200,
      (a, id, body) => drafts.save(a, id, body),
    ),
  );
  app.post(
    "/api/v1/reply-drafts/:id/approve",
    auth,
    write(
      (id) => `POST /reply-drafts/${id}/approve`,
      200,
      (a, id, body) => drafts.approve(a, id, body),
    ),
  );
  app.post(
    "/api/v1/reply-drafts/:id/send",
    auth,
    write(
      (id) => `POST /reply-drafts/${id}/send`,
      200,
      (a, id) => drafts.send(a, id),
    ),
  );
  app.post(
    "/api/v1/reply-drafts/:id/cancel",
    auth,
    write(
      (id) => `POST /reply-drafts/${id}/cancel`,
      200,
      (a, id) => drafts.cancel(a, id),
    ),
  );
}
