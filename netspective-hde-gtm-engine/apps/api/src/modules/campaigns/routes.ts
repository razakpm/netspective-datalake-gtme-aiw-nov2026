import rateLimit from "@fastify/rate-limit";
import type { SqliteDatabase } from "@gtm/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Authz } from "../../http/authz.js";
import { HttpError, parseOrThrow } from "../../http/errors.js";
import { catalogueActor, IdParam, mutate } from "../../platform/catalogue-routes.js";
import type { CampaignService } from "./campaigns.js";
import type { MessageService } from "./messages.js";
import type { SendService } from "./send.js";
import type { EmailSettingsService } from "./settings.js";
import type { UnsubscribeService } from "./unsubscribe.js";

// Campaign, message, email-settings and public unsubscribe routes (feature 009; contract
// content.openapi.yaml). Permissions are checked, and refusals audited, in the services. The two unsubscribe
// routes are public, rate limited, and never echo their input.

export interface CampaignRouteDeps {
  db: SqliteDatabase;
  campaigns: CampaignService;
  messages: MessageService;
  send: SendService;
  settings: EmailSettingsService;
  unsubscribe: UnsubscribeService;
  authz: Authz;
  publicLimitPerMinute?: number;
  now?: () => Date;
}

type Reply = { status(code: number): { send(body: unknown): unknown } };
const RecipientParam = z.object({
  id: z.string().min(1).max(100),
  recipientId: z.string().min(1).max(100),
});
const TokenParam = z.object({ token: z.string().min(1).max(400) });

export async function registerCampaignRoutes(
  app: FastifyInstance,
  deps: CampaignRouteDeps,
): Promise<void> {
  const { db, campaigns, messages, send, settings, authz } = deps;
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
  const post = (
    path: string,
    status: number,
    handler: (a: ReturnType<typeof actor>, id: string, body: unknown) => unknown,
  ) =>
    app.post(`/api/v1${path}`, auth, async (request, reply) => {
      const { id } = parseOrThrow(IdParam, request.params);
      const a = actor(request);
      return run(request, reply, `POST ${path.replace(":id", id)}`, request.body, status, () =>
        handler(a, id, request.body),
      );
    });

  app.get("/api/v1/campaigns", auth, async (request) => ({
    items: campaigns.list(actor(request), request.query),
  }));
  app.post("/api/v1/campaigns", auth, async (request, reply) => {
    const a = actor(request);
    return run(request, reply, "POST /campaigns", request.body, 201, () =>
      campaigns.create(a, request.body),
    );
  });
  app.get("/api/v1/campaigns/:id", auth, async (request) =>
    campaigns.get(actor(request), parseOrThrow(IdParam, request.params).id),
  );
  post("/campaigns/:id/recipients", 200, (a, id, body) => campaigns.addRecipients(a, id, body));
  app.post("/api/v1/campaigns/:id/recipients/:recipientId/remove", auth, async (request, reply) => {
    const { id, recipientId } = parseOrThrow(RecipientParam, request.params);
    const a = actor(request);
    return run(
      request,
      reply,
      `POST /campaigns/${id}/recipients/${recipientId}/remove`,
      request.body,
      200,
      () => campaigns.removeRecipient(a, id, recipientId),
    );
  });
  post("/campaigns/:id/evaluate", 200, (a, id) => campaigns.reevaluate(a, id));
  post("/campaigns/:id/submit", 200, (a, id) => campaigns.submit(a, id));
  post("/campaigns/:id/approvals", 201, (a, id, body) => campaigns.decide(a, id, body).approval);
  post("/campaigns/:id/send", 200, (a, id) => {
    send.queue(a, id);
    return campaigns.get(a, id);
  });
  post("/campaigns/:id/cancel", 200, (a, id, body) => campaigns.cancel(a, id, body));
  app.get("/api/v1/campaigns/:id/messages", auth, async (request) => ({
    items: messages.list(actor(request), parseOrThrow(IdParam, request.params).id),
  }));
  app.get("/api/v1/messages/:id", auth, async (request) =>
    messages.get(actor(request), parseOrThrow(IdParam, request.params).id),
  );
  app.put("/api/v1/messages/:id/personalisation", auth, async (request, reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    const a = actor(request);
    return run(request, reply, `PUT /messages/${id}/personalisation`, request.body, 200, () =>
      messages.editPersonalisation(a, id, request.body),
    );
  });

  app.get("/api/v1/email/status", auth, async (request) => settings.status(actor(request)));
  app.get("/api/v1/email/sender-identity", auth, async (request) =>
    settings.getIdentity(actor(request)),
  );
  app.put("/api/v1/email/sender-identity", auth, async (request, reply) => {
    const a = actor(request);
    return run(request, reply, "PUT /email/sender-identity", request.body, 200, () =>
      settings.saveIdentity(a, request.body),
    );
  });
  app.post("/api/v1/email/sender-identity/verify", auth, async (request, reply) => {
    const a = actor(request);
    return run(request, reply, "POST /email/sender-identity/verify", request.body, 200, () =>
      settings.verify(a),
    );
  });
  app.get("/api/v1/email/compliance-policies", auth, async (request) => ({
    items: settings.listPolicies(actor(request)),
  }));
  app.post("/api/v1/email/compliance-policies", auth, async (request, reply) => {
    const a = actor(request);
    return run(request, reply, "POST /email/compliance-policies", request.body, 201, () =>
      settings.proposePolicy(a, request.body),
    );
  });
  post("/email/compliance-policies/:id/approve", 200, (a, id) => settings.approvePolicy(a, id));

  // Public: no sign-in, rate limited, generic answers that reveal nothing about the token or an address.
  const limit = deps.publicLimitPerMinute ?? 30;
  await app.register(async (pub) => {
    await pub.register(rateLimit, {
      global: false,
      keyGenerator: (request) => request.ip,
      errorResponseBuilder: () =>
        new HttpError(
          429,
          "Too many requests",
          "Too many requests. Please wait a minute and try again.",
          {
            codes: ["rate_limited"],
          },
        ),
    });
    pub.addContentTypeParser(
      "application/x-www-form-urlencoded",
      { parseAs: "string", bodyLimit: 1024 },
      (_request, body, done) => done(null, body),
    );
    const tokenOf = (params: unknown) => {
      const r = TokenParam.safeParse(params);
      return r.success ? r.data.token : "";
    };
    pub.get(
      "/api/v1/public/unsubscribe/:token",
      { config: { rateLimit: { max: limit, timeWindow: "1 minute" } } },
      async (request, reply) => {
        void reply.header("cache-control", "no-store");
        // The token is not looked at: a valid and a bad one get the same page.
        void tokenOf(request.params);
        return deps.unsubscribe.describe();
      },
    );
    pub.post(
      "/api/v1/public/unsubscribe/:token",
      { config: { rateLimit: { max: limit, timeWindow: "1 minute" } } },
      async (request, reply) => {
        void reply.header("cache-control", "no-store");
        const body = typeof request.body === "string" ? request.body : "";
        const via = body.includes("List-Unsubscribe=One-Click") ? "one_click" : "link";
        return deps.unsubscribe.perform(tokenOf(request.params), via);
      },
    );
  });
}
