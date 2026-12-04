import type { FastifyInstance } from "fastify";
import type { Authz } from "../../http/authz.js";
import { parseOrThrow } from "../../http/errors.js";
import { catalogueActor, IdParam } from "../../platform/catalogue-routes.js";
import type { EngagementHistoryService } from "./history.js";

// Engagement history routes (feature 010 US4; contract engagement.openapi.yaml). Read only, `engagement.read`.
export interface HistoryRouteDeps {
  history: EngagementHistoryService;
  authz: Authz;
  now?: () => Date;
}

export function registerHistoryRoutes(app: FastifyInstance, deps: HistoryRouteDeps) {
  const auth = { preHandler: [deps.authz.authenticate] };
  const actor = (r: Parameters<typeof catalogueActor>[0]) => catalogueActor(r, deps.now);
  app.get("/api/v1/accounts/:id/engagement", auth, async (request) => {
    const { id } = parseOrThrow(IdParam, request.params);
    return deps.history.ofAccount(actor(request), id, request.query);
  });
  app.get("/api/v1/contacts/:id/engagement", auth, async (request) => {
    const { id } = parseOrThrow(IdParam, request.params);
    return deps.history.ofContact(actor(request), id, request.query);
  });
}
