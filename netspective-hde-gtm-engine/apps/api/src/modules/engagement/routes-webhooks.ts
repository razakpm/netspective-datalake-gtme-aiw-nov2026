import type { SqliteDatabase } from "@gtm/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Authz } from "../../http/authz.js";
import { parseOrThrow } from "../../http/errors.js";
import { catalogueActor, IdParam, mutate } from "../../platform/catalogue-routes.js";
import type { WebhookIngress } from "./webhook-ingress.js";
import type { WebhookSourceService } from "./webhook-sources.js";

// Webhook routes (feature 010; contract engagement.openapi.yaml). The ingress is public: it reads the raw body,
// runs its own PHI guard and verification (research R-02), and answers without echoing anything. The other
// routes need a signed-in caller; permissions are checked, and refusals audited, in the services.

export interface WebhookRouteDeps {
  db: SqliteDatabase;
  ingress: WebhookIngress;
  sources: WebhookSourceService;
  authz: Authz;
  now?: () => Date;
}

const SourceParam = z.object({ sourceKey: z.string().regex(/^[a-z0-9-]{3,40}$/) });
const KeyParam = z.object({ key: z.string().regex(/^[a-z0-9-]{3,40}$/) });

export async function registerWebhookRoutes(
  app: FastifyInstance,
  deps: WebhookRouteDeps,
): Promise<void> {
  const { db, ingress, sources, authz } = deps;
  const auth = { preHandler: [authz.authenticate] };
  const actor = (r: Parameters<typeof catalogueActor>[0]) => catalogueActor(r, deps.now);

  await app.register(async (pub) => {
    // Keep the body exactly as received: verification is over the raw bytes.
    pub.removeAllContentTypeParsers();
    pub.addContentTypeParser("*", { parseAs: "string", bodyLimit: 1_048_576 }, (_req, body, done) =>
      done(null, body),
    );
    pub.post(
      "/api/v1/webhooks/:sourceKey",
      { config: { skipPhiGuard: true }, bodyLimit: 1_048_576 },
      async (request, reply) => {
        const params = SourceParam.safeParse(request.params);
        if (!params.success)
          return reply
            .status(404)
            .type("application/problem+json")
            .send({
              type: "about:blank",
              title: "Not found",
              status: 404,
              codes: ["unknown_source"],
            });
        const result = await ingress.receive({
          sourceKey: params.data.sourceKey,
          headers: request.headers,
          rawBody: typeof request.body === "string" ? request.body : "",
        });
        if (result.status === 200) return reply.status(200).send(result.body);
        const b = result.body as { title: string; codes: string[] };
        return reply
          .status(result.status)
          .type("application/problem+json")
          .send({ type: "about:blank", title: b.title, status: result.status, codes: b.codes });
      },
    );
  });

  app.get("/api/v1/webhook-sources", auth, async (request) => ({
    items: sources.list(actor(request)),
  }));
  app.put("/api/v1/webhook-sources/:key", auth, async (request, reply) => {
    const { key } = parseOrThrow(KeyParam, request.params);
    const a = actor(request);
    const r = await mutate(
      db,
      request,
      `PUT /webhook-sources/${key}`,
      request.body,
      200,
      deps.now,
      () => sources.update(a, key, request.body),
    );
    return reply.status(r.status).send(r.body);
  });
  app.get("/api/v1/webhook-events", auth, async (request) => ({
    items: sources.events(actor(request), request.query),
  }));
  app.get("/api/v1/sns-subscriptions", auth, async (request) => ({
    items: sources.subscriptions(actor(request)),
  }));
  app.post("/api/v1/sns-subscriptions/:id/decision", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    const r = await mutate(
      db,
      request,
      `POST /sns-subscriptions/${id}/decision`,
      request.body,
      200,
      deps.now,
      () => sources.decideSubscription(a, id, request.body),
    );
    return reply.status(r.status).send(r.body);
  });
}
