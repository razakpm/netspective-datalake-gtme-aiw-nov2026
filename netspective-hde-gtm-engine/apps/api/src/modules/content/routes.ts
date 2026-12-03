import type { SqliteDatabase } from "@gtm/db";
import type { FastifyInstance } from "fastify";
import type { Authz } from "../../http/authz.js";
import { parseOrThrow } from "../../http/errors.js";
import { catalogueActor, IdParam, mutate } from "../../platform/catalogue-routes.js";
import type { OpportunityService } from "./opportunities.js";
import type { AssetService } from "./assets.js";
import type { ContentAssistant } from "./assistant.js";

// Content routes (feature 009; contract content.openapi.yaml). Permissions are checked, and refusals
// audited, in the services. Nothing here sends a message.

export interface ContentRouteDeps {
  db: SqliteDatabase;
  opportunities: OpportunityService;
  assets: AssetService;
  assistant: ContentAssistant;
  authz: Authz;
  now?: () => Date;
}

type Reply = { status(code: number): { send(body: unknown): unknown } };

export function registerContentRoutes(app: FastifyInstance, deps: ContentRouteDeps): void {
  const { db, opportunities, assets, assistant, authz } = deps;
  const auth = { preHandler: [authz.authenticate] };
  const actor = (r: Parameters<typeof catalogueActor>[0]) => catalogueActor(r, deps.now);
  const run = async <T>(
    request: Parameters<typeof catalogueActor>[0],
    reply: Reply,
    route: string,
    body: unknown,
    status: number,
    handler: () => T,
  ) => {
    const result = await mutate(db, request, route, body, status, deps.now, handler);
    return reply.status(result.status).send(result.body);
  };

  app.get("/api/v1/content-opportunities", auth, async (request) => ({
    items: opportunities.list(actor(request), request.query),
  }));
  app.post("/api/v1/content-opportunities", auth, async (request, reply) => {
    const a = actor(request);
    return run(request, reply, "POST /content-opportunities", request.body, 201, () =>
      opportunities.create(a, request.body),
    );
  });
  app.get("/api/v1/content-opportunities/:id", auth, async (request) =>
    opportunities.get(actor(request), parseOrThrow(IdParam, request.params).id),
  );
  app.post("/api/v1/content-opportunities/:id/transition", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    return run(
      request,
      reply,
      `POST /content-opportunities/${id}/transition`,
      request.body,
      200,
      () => opportunities.transition(a, id, request.body),
    );
  });

  app.post("/api/v1/content-opportunities/:id/assets", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    return run(request, reply, `POST /content-opportunities/${id}/assets`, request.body, 201, () =>
      assets.create(a, id, request.body),
    );
  });
  app.post("/api/v1/content-opportunities/:id/drafts", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    return run(request, reply, `POST /content-opportunities/${id}/drafts`, request.body, 201, () =>
      assistant.requestDraft(a, id, request.body),
    );
  });
  app.get("/api/v1/content-assets/:id", auth, async (request) =>
    assets.get(actor(request), parseOrThrow(IdParam, request.params).id),
  );
  app.put("/api/v1/content-assets/:id", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    return run(request, reply, `PUT /content-assets/${id}`, request.body, 200, () =>
      assets.save(a, id, request.body),
    );
  });
  app.post("/api/v1/content-checks", auth, async (request, reply) => {
    const a = actor(request);
    return run(request, reply, "POST /content-checks", request.body, 200, () =>
      assets.check(a, request.body),
    );
  });
  app.post("/api/v1/content-versions/:id/review", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    return run(request, reply, `POST /content-versions/${id}/review`, request.body, 201, () =>
      assets.review(a, id, request.body),
    );
  });
}
