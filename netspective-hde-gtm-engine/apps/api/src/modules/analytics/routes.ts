import type { SqliteDatabase } from "@gtm/db";
import type { FastifyInstance } from "fastify";
import type { Authz } from "../../http/authz.js";
import { parseOrThrow } from "../../http/errors.js";
import { z } from "zod";
import { catalogueActor, IdParam, mutate } from "../../platform/catalogue-routes.js";

const KpiKeyParam = z.object({ kpiKey: z.string().min(1).max(100) });
import type { ExperimentService } from "./experiments.js";
import type { KpiService } from "./kpis.js";
import type { ReportService } from "./reports.js";

// Analytics routes (feature 012; contract pipeline.openapi.yaml). Permissions are checked, and refusals audited, in
// the services; each change takes an Idempotency-Key. `format=csv` returns the same figures and filters as a file.
export interface AnalyticsRouteDeps {
  db: SqliteDatabase;
  experiments: ExperimentService;
  kpis: KpiService;
  reports: ReportService;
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

export function registerAnalyticsRoutes(app: FastifyInstance, deps: AnalyticsRouteDeps) {
  const { db, experiments, kpis, reports } = deps;
  const auth = { preHandler: [deps.authz.authenticate] };
  const actor = (r: Parameters<typeof catalogueActor>[0]) => catalogueActor(r, deps.now);
  const change = (
    path: string,
    status: number,
    run: (a: ReturnType<typeof actor>, id: string, body: unknown) => unknown,
  ) =>
    app.post(`/api/v1/experiments/:id/${path}`, auth, async (request: Req, reply: Reply) => {
      const { id } = parseOrThrow(IdParam, request.params);
      const a = actor(request);
      const r = await mutate(
        db,
        request,
        `POST /experiments/${id}/${path}`,
        request.body,
        status,
        deps.now,
        () => run(a, id, request.body),
      );
      return reply.status(r.status).send(r.body);
    });

  app.get("/api/v1/experiments", auth, async (request) => experiments.list(actor(request)));
  app.post("/api/v1/experiments", auth, async (request: Req, reply: Reply) => {
    const a = actor(request);
    const r = await mutate(db, request, "POST /experiments", request.body, 201, deps.now, () =>
      experiments.create(a, request.body),
    );
    return reply.status(r.status).send(r.body);
  });
  app.get("/api/v1/experiments/:id", auth, async (request: Req) => {
    const { id } = parseOrThrow(IdParam, request.params);
    return experiments.get(actor(request), id);
  });
  change("start", 200, (a, id, body) => experiments.start(a, id, body));
  change("revisions", 200, (a, id, body) => experiments.revise(a, id, body));
  change("cohort", 200, (a, id, body) => experiments.changeCohort(a, id, body));
  change("observations", 201, (a, id, body) => experiments.recordObservation(a, id, body));
  change("decisions", 201, (a, id, body) => experiments.decide(a, id, body));

  const json = (reply: Reply, r: object) =>
    "csv" in r
      ? reply.header("content-type", "text/csv; charset=utf-8").send((r as { csv: string }).csv)
      : r;
  app.get("/api/v1/analytics/offers", auth, async (request: Req, reply: Reply) =>
    json(reply, kpis.funnels(actor(request), request.query)),
  );
  app.get("/api/v1/analytics/qualification", auth, async (request: Req, reply: Reply) =>
    json(reply, kpis.qualification(actor(request), request.query)),
  );
  app.get("/api/v1/analytics/kpis", auth, async (request: Req, reply: Reply) =>
    json(reply, kpis.kpis(actor(request), request.query)),
  );
  app.post("/api/v1/analytics/refresh", auth, async (request: Req, reply: Reply) => {
    const a = actor(request);
    const r = await mutate(
      db,
      request,
      "POST /analytics/refresh",
      request.body ?? {},
      200,
      deps.now,
      () => kpis.refresh(a),
    );
    return reply.status(r.status).send(r.body);
  });
  app.get("/api/v1/analytics/targets", auth, async (request: Req) =>
    kpis.listTargets(actor(request)),
  );
  app.post("/api/v1/analytics/targets/:kpiKey", auth, async (request: Req, reply: Reply) => {
    const { kpiKey } = parseOrThrow(KpiKeyParam, request.params);
    const a = actor(request);
    const r = await mutate(
      db,
      request,
      `POST /analytics/targets/${kpiKey}`,
      request.body,
      201,
      deps.now,
      () => kpis.updateTarget(a, kpiKey, request.body),
    );
    return reply.status(r.status).send(r.body);
  });
  app.get("/api/v1/analytics/reports", auth, async (request: Req) => reports.list(actor(request)));
  app.post("/api/v1/analytics/reports", auth, async (request: Req, reply: Reply) => {
    const a = actor(request);
    const r = await mutate(
      db,
      request,
      "POST /analytics/reports",
      request.body,
      201,
      deps.now,
      () => reports.saveCopy(a, request.body),
    );
    return reply.status(r.status).send(r.body);
  });
  app.get("/api/v1/analytics/reports/:id/run", auth, async (request: Req, reply: Reply) => {
    const { id } = parseOrThrow(IdParam, request.params);
    return json(reply, reports.run(actor(request), id, request.query));
  });
}
