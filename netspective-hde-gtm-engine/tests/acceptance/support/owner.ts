import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { KnownFailures, type Owner } from "./schemas.js";

const here = dirname(fileURLToPath(import.meta.url));
export const ACCEPTANCE_ROOT = join(here, "..");

/** `[008 FR-020] title`: the owning feature and requirement go first so a failure line opens the spec. */
export function owned(owner: Owner | string, title: string): string {
  const tag = typeof owner === "string" ? owner : `${owner.feature} ${owner.requirement}`;
  return `[${tag}] ${title}`;
}

export interface KnownFailureDecision {
  skip: boolean;
  reason?: string;
}

/**
 * A known failure carries a ticket and an expiry (FR-025). Before the expiry the check is skipped with the
 * ticket named; on or after it the call throws, so an expired entry fails the run.
 */
export function knownFailure(
  id: string,
  today: Date = new Date(),
  failures: KnownFailures = KnownFailures.parse(
    JSON.parse(readFileSync(join(ACCEPTANCE_ROOT, "known-failures.json"), "utf8")),
  ),
): KnownFailureDecision {
  const entry = failures.failures.find((f) => f.id === id);
  if (!entry) return { skip: false };
  const day = today.toISOString().slice(0, 10);
  if (day >= entry.expires) {
    throw new Error(
      `known failure ${id} (${entry.ticket}, owner ${entry.owner.feature} ${entry.owner.requirement}) expired on ${entry.expires}: fix it or renew the ticket`,
    );
  }
  return { skip: true, reason: `known failure ${entry.ticket} until ${entry.expires}` };
}
