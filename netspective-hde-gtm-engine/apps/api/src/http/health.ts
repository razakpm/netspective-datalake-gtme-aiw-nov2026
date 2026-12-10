import { pendingMigrations, type SqliteDatabase } from "@gtm/db";
import type { FastifyInstance } from "fastify";

// Unauthenticated operational endpoints (task T127, spec FR-044, SC-009; contract
// specs/001-project-foundation/contracts/health.openapi.yaml). A response names failing checks only: no
// error text, hostnames, versions, secrets or user data. Every check is bounded so the answer comes back
// within a second.

export type CheckName = "database" | "migrations" | "job_queue" | "identity_provider_keys";
export type CheckStatus = "ok" | "failing";

export interface HealthDeps {
  db: SqliteDatabase;
  /** Whether the identity provider key set is usable; omitted means the check is not run. */
  keysReady?: () => Promise<boolean>;
  /** Upper bound for an asynchronous check, in milliseconds. */
  timeoutMs?: number;
  migrationsDir?: string;
}

const safely = (check: () => boolean): CheckStatus => {
  try {
    return check() ? "ok" : "failing";
  } catch {
    return "failing";
  }
};

async function bounded(check: () => Promise<boolean>, ms: number): Promise<CheckStatus> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  try {
    return (await Promise.race([check().catch(() => false), timeout])) ? "ok" : "failing";
  } finally {
    clearTimeout(timer);
  }
}

export async function readiness(
  deps: HealthDeps,
): Promise<{ status: "ready" | "not_ready"; checks: { name: CheckName; status: CheckStatus }[] }> {
  const { db } = deps;
  const database = safely(() => db.raw.prepare("SELECT 1 AS ok").get() !== undefined);
  const checks: { name: CheckName; status: CheckStatus }[] = [
    { name: "database", status: database },
    {
      name: "migrations",
      status:
        database === "ok"
          ? safely(() => pendingMigrations(db, deps.migrationsDir).length === 0)
          : "failing",
    },
    {
      name: "job_queue",
      status:
        database === "ok"
          ? safely(() => {
              db.raw.prepare("SELECT count(*) AS c FROM job WHERE state = 'queued'").get();
              return true;
            })
          : "failing",
    },
  ];
  if (deps.keysReady)
    checks.push({
      name: "identity_provider_keys",
      status: await bounded(deps.keysReady, deps.timeoutMs ?? 800),
    });
  return { status: checks.every((c) => c.status === "ok") ? "ready" : "not_ready", checks };
}

export function registerHealthRoutes(app: FastifyInstance, deps: HealthDeps): void {
  app.get("/health/live", async (_request, reply) =>
    reply.header("cache-control", "no-store").send({ status: "alive" }),
  );
  app.get("/health/ready", async (_request, reply) => {
    const result = await readiness(deps);
    return reply
      .status(result.status === "ready" ? 200 : 503)
      .header("cache-control", "no-store")
      .send(result);
  });
}
