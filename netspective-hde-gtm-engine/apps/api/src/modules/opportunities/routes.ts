import type { SqliteDatabase } from "@gtm/db";
import type { FastifyInstance } from "fastify";
import type { Authz } from "../../http/authz.js";
import { parseOrThrow } from "../../http/errors.js";
import { catalogueActor, IdParam, mutate } from "../../platform/catalogue-routes.js";
import type { ScopeRequestService } from "./scope-requests.js";

// Scope request routes (feature 008; contract qualification.openapi.yaml). Permissions are checked, and
// refusals audited, in the service. Creating a scope request sends nothing to anyone.

export interface OpportunityRouteDeps {
  db: SqliteDatabase;
  scopeRequests: ScopeRequestService;
  authz: Authz;
  now?: () => Date;
}

export function registerOpportunityRoutes(app: FastifyInstance, deps: OpportunityRouteDeps): void {
  const { db, scopeRequests, authz } = deps;
  const auth = { preHandler: [authz.authenticate] };
  const actor = (r: Parameters<typeof catalogueActor>[0]) => catalogueActor(r, deps.now);

  app.get("/api/v1/scope-requests", auth, async (request) => ({
    items: scopeRequests.list(actor(request), request.query),
  }));
  app.post("/api/v1/scope-requests", auth, async (request, reply) => {
    const a = actor(request);
    const result = await mutate(
      db,
      request,
      "POST /scope-requests",
      request.body,
      201,
      deps.now,
      () => scopeRequests.create(a, request.body),
    );
    return reply.status(result.status).send(result.body);
  });
  app.get("/api/v1/scope-requests/:id", auth, async (request) =>
    scopeRequests.get(actor(request), parseOrThrow(IdParam, request.params).id),
  );
  app.post("/api/v1/scope-requests/:id/revisions", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    const result = await mutate(
      db,
      request,
      `POST /scope-requests/${id}/revisions`,
      request.body,
      201,
      deps.now,
      () => scopeRequests.revise(a, id, request.body),
    );
    return reply.status(result.status).send(result.body);
  });
  app.post("/api/v1/scope-requests/:id/withdraw", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    const result = await mutate(
      db,
      request,
      `POST /scope-requests/${id}/withdraw`,
      request.body,
      200,
      deps.now,
      () => scopeRequests.withdraw(a, id, request.body),
    );
    return reply.status(result.status).send(result.body);
  });
}
