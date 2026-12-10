import type { SqliteDatabase } from "@gtm/db";
import type { AppConfig } from "../config/index.js";
import { purgeExpiredIdempotency } from "../http/idempotency-purge.js";
import { dropExpiredAuditPeriods, type QuarantineService } from "../modules/audit/index.js";
import { purgeJobDetails, type RecurringSchedule } from "../modules/jobs/index.js";
import { purgeAiInvocations } from "../modules/providers/index.js";
import type { HandlerRegistry } from "./registry.js";

// Foundation retention jobs (task T130, spec FR-053, FR-028, SC-014). Each runs once a day and is idempotent:
// a second run in the same day finds nothing more to remove. Every removal is audited by the function it calls.
// The periods come only from configuration (RETENTION_*).

export const RETENTION_QUEUES = [
  "audit.retention",
  "jobs.retention",
  "idempotency.retention",
  "quarantine.retention",
  "ai_invocations.retention",
] as const;

export const RETENTION_SCHEDULES: RecurringSchedule[] = RETENTION_QUEUES.map((queue) => ({
  name: queue,
  queue,
  everySeconds: 86_400,
}));

export interface RetentionDeps {
  db: SqliteDatabase;
  quarantine: QuarantineService;
  retention: AppConfig["retention"];
  now?: () => Date;
}

export function registerRetentionHandlers(registry: HandlerRegistry, deps: RetentionDeps): void {
  const now = deps.now ?? (() => new Date());
  registry.register("audit.retention", () => {
    dropExpiredAuditPeriods(deps.db, { retentionMonths: deps.retention.auditYears * 12, now });
  });
  registry.register("jobs.retention", () => {
    purgeJobDetails(deps.db, { olderThanDays: deps.retention.jobDetailDays, now });
  });
  registry.register("idempotency.retention", () => {
    purgeExpiredIdempotency(deps.db, { now });
  });
  registry.register("quarantine.retention", () => {
    deps.db.transaction((tx) => deps.quarantine.purgeExpired(tx));
  });
  registry.register("ai_invocations.retention", () => {
    purgeAiInvocations(deps.db, { retentionMonths: deps.retention.aiInvocationMonths, now });
  });
}
