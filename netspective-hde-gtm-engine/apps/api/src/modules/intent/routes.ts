import type { SqliteDatabase } from "@gtm/db";
import type { FastifyInstance } from "fastify";
import type { Authz } from "../../http/authz.js";
import { parseOrThrow } from "../../http/errors.js";
import { catalogueActor, IdParam, mutate } from "../../platform/catalogue-routes.js";
import type { IntentActions } from "./actions.js";
import type { IntentRequests } from "./requests.js";

// Intent routes (feature 011; contract intent.openapi.yaml). Permissions are checked, and refusals audited, in the
// services; each change takes an Idempotency-Key.
export interface IntentRouteDeps {
  db: SqliteDatabase;
  actions: IntentActions;
  requests: IntentRequests;
  authz: Authz;
  now?: () => Date;
}

type Req = Parameters<typeof catalogueActor>[0] & { params: unknown; body: unknown };
type Reply = { status: (n: number) => { send: (b: unknown) => unknown } };

export function registerIntentRoutes(app: FastifyInstance, deps: IntentRouteDeps) {
  const { db, actions, requests } = deps;
  const auth = { preHandler: [deps.authz.authenticate] };
  const actor = (r: Parameters<typeof catalogueActor>[0]) => catalogueActor(r, deps.now);

  app.get("/api/v1/accounts/:id/intent", auth, async (request) => {
    const { id } = parseOrThrow(IdParam, request.params);
    return actions.current(actor(request), id);
  });
  app.get("/api/v1/accounts/:id/intent/history", auth, async (request) => {
    const { id } = parseOrThrow(IdParam, request.params);
    return actions.history(actor(request), id);
  });
  app.post("/api/v1/accounts/:id/intent/evaluations", auth, async (request: Req, reply: Reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    const r = await mutate(
      db,
      request,
      `POST /accounts/${id}/intent/evaluations`,
      request.body ?? {},
      200,
      deps.now,
      () => requests.evaluateAccount(a, id),
    );
    return reply.status(r.status).send(r.body);
  });
  app.post("/api/v1/intent/evaluations", auth, async (request: Req, reply: Reply) => {
    const a = actor(request);
    const r = await mutate(
      db,
      request,
      "POST /intent/evaluations",
      request.body,
      202,
      deps.now,
      () => requests.evaluateAll(a, request.body),
    );
    return reply.status(r.status).send(r.body);
  });
  app.get("/api/v1/next-best-actions", auth, async (request) =>
    actions.list(actor(request), request.query),
  );
  app.get("/api/v1/next-best-actions/:id", auth, async (request) => {
    const { id } = parseOrThrow(IdParam, request.params);
    return actions.get(actor(request), id);
  });
  app.post("/api/v1/next-best-actions/:id/decisions", auth, async (request: Req, reply: Reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    const r = await mutate(
      db,
      request,
      `POST /next-best-actions/${id}/decisions`,
      request.body,
      200,
      deps.now,
      () => actions.decide(a, id, request.body),
    );
    return reply.status(r.status).send(r.body);
  });
}
