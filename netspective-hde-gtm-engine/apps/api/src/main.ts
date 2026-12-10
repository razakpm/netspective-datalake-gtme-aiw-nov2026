import { buildHttpApp, buildServices, openDatabase } from "./app.js";
import { loadConfig } from "./config/index.js";
import { createLogger, registerSecrets } from "./logging/logger.js";
import { Worker } from "./worker/bootstrap.js";
import { tickSchedules } from "./modules/jobs/index.js";
import { HandlerRegistry } from "./worker/registry.js";
import { registerCatalogueHandlers } from "./worker/catalogue-handlers.js";
import { registerResearchHandlers } from "./worker/research-handlers.js";
import { registerWorkshopHandlers } from "./worker/workshop-handlers.js";
import { registerCampaignHandlers } from "./worker/campaign-handlers.js";
import { registerEngagementHandlers } from "./worker/engagement-handlers.js";
import { registerIntentHandlers } from "./worker/intent-handlers.js";
import { registerPipelineHandlers } from "./worker/pipeline-handlers.js";
import { registerRetentionHandlers, RETENTION_SCHEDULES } from "./worker/retention-handlers.js";
import { nightlyDue } from "./modules/intent/index.js";

// Entry point. One codebase runs the HTTP role, the worker role, or both: `--role http|worker|both`
// overrides APP_ROLE (spec FR-023, task T078). Persistence is SQLite for the first version (ADR-015);
// the file is GTM_SQLITE_PATH, default ./.data/gtm.db.

function roleFromArgs(fallback: "http" | "worker" | "both"): "http" | "worker" | "both" {
  const i = process.argv.indexOf("--role");
  const value = i >= 0 ? process.argv[i + 1] : undefined;
  if (value === undefined) return fallback;
  if (value === "http" || value === "worker" || value === "both") return value;
  throw new Error("--role must be http, worker or both");
}

async function main(): Promise<void> {
  const config = loadConfig();
  registerSecrets(config.secretValues);
  const logger = createLogger({ level: config.logLevel });
  const role = roleFromArgs(config.role);

  const dbPath = process.env["GTM_SQLITE_PATH"] ?? "./.data/gtm.db";
  if (dbPath !== ":memory:") {
    const { mkdirSync } = await import("node:fs");
    const { dirname } = await import("node:path");
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = openDatabase(dbPath);
  const services = buildServices(config, db);

  let worker: Worker | undefined;
  let scheduleTimer: NodeJS.Timeout | undefined;
  if (role === "worker" || role === "both") {
    const registry = new HandlerRegistry();
    if (config.env !== "production") {
      const { registerSyntheticJobs } = await import("../test-support/jobs/index.js");
      registerSyntheticJobs(registry);
    }
    registerResearchHandlers(registry, {
      runner: services.research.runner,
      schedules: services.research.schedules,
      staleness: () =>
        services.research.staleness.apply({
          userId: null,
          actorType: "system",
          correlationId: null,
        }).staled,
    });
    registerCatalogueHandlers(registry, { staleness: services.catalogue.claimStaleness });
    registerWorkshopHandlers(registry, { retention: services.workshops.retention });
    registerCampaignHandlers(registry, { send: services.campaigns.send });
    registerEngagementHandlers(registry, { stack: services.replies });
    registerIntentHandlers(registry, { stack: services.intent });
    registerPipelineHandlers(registry, { stack: services.pipeline });
    // Feature 001 (T130): audit periods, job details, idempotency records, quarantine content, AI invocations.
    registerRetentionHandlers(registry, {
      db: services.db,
      quarantine: services.quarantine,
      retention: config.retention,
    });
    worker = new Worker({ service: services.jobs, registry, logger });
    worker.start();
    // Recurring jobs: the research schedule tick (hourly) and the hypothesis staleness check (daily).
    scheduleTimer = setInterval(() => {
      try {
        tickSchedules(services.jobs, [
          ...RETENTION_SCHEDULES,
          { name: "research.schedule", queue: "research.schedule", everySeconds: 3600 },
          { name: "hypotheses.staleness", queue: "hypotheses.staleness", everySeconds: 86_400 },
          { name: "claims.staleness", queue: "claims.staleness", everySeconds: 86_400 },
          // Feature 009: release queued messages within the rate limits (sending off keeps them queued).
          { name: "email.release", queue: "email.release", everySeconds: 60 },
          // Feature 010: re-match provider events that arrived before their send record.
          { name: "webhooks.rematch", queue: "webhooks.rematch", everySeconds: 300 },
          // Feature 010: project source events into the one engagement history.
          {
            name: "engagement.project",
            queue: "engagement.project",
            everySeconds: config.replies.projectEverySeconds,
          },
          // Feature 010: remove webhook bodies and reply text after 90 days (decided 2026-12-03).
          { name: "engagement.retention", queue: "engagement.retention", everySeconds: 86_400 },
          // Feature 011: re-evaluate accounts after relevant events (batched), and the nightly run.
          {
            name: "intent.watch",
            queue: "intent.watch",
            everySeconds: config.intent.watchEverySeconds,
          },
          // Feature 012: the pipeline reads the outbox for stage changes (the other jobs are added by their tasks).
          {
            name: "opportunities.watch",
            queue: "opportunities.watch",
            everySeconds: config.pipeline.watchEverySeconds,
          },
          // The CRM push runs only when a provider is configured (none is the default; nothing is ever sent).
          ...(config.pipeline.crmProvider !== "none"
            ? [{ name: "crm.push", queue: "crm.push", everySeconds: 60 }]
            : []),
          {
            name: "analytics.ingest",
            queue: "analytics.ingest",
            everySeconds: config.pipeline.ingestEverySeconds,
          },
          ...(nightlyDue(config.intent.nightlyAt)
            ? [{ name: "intent.nightly", queue: "intent.nightly", everySeconds: 86_400 }]
            : []),
          ...(config.workshops.retentionJobEnabled
            ? [
                {
                  name: "workshops.retention",
                  queue: "workshops.retention",
                  everySeconds: 86_400,
                },
              ]
            : []),
        ]);
      } catch (error) {
        logger.warn({ err: error }, "could not enqueue recurring jobs");
      }
    }, 60_000);
    logger.info({ queues: registry.queues() }, "worker started");
  }

  let app: Awaited<ReturnType<typeof buildHttpApp>> | undefined;
  if (role === "http" || role === "both") {
    app = await buildHttpApp(config, logger, services);
    await app.listen({ port: config.port, host: "0.0.0.0" });
  }

  const shutdown = async () => {
    logger.info("shutting down");
    if (scheduleTimer) clearInterval(scheduleTimer);
    await worker?.stop();
    await app?.close();
    db.close();
    process.exit(0);
  };
  process.once("SIGTERM", () => void shutdown());
  process.once("SIGINT", () => void shutdown());
}

main().catch((error: unknown) => {
  // loadConfig errors name settings only and never include values, so printing the message is safe.
  console.error(error instanceof Error ? error.message : "startup failed");
  process.exit(1);
});
