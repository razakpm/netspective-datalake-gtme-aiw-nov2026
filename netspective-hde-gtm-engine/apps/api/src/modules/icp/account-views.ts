import type { SqliteDatabase } from "@gtm/db";
import { priorityEligibility, type FitStatus } from "@gtm/domain";
import type { AccountViewHooks } from "../accounts/index.js";
import { checkSuppression } from "../contacts/index.js";
import { currentFit } from "./assessments.js";
import { latestOverride } from "./routes.js";

// The account list and detail views (feature 002 FR-030, FR-041, task T094): the latest fit per ICP, the
// single rule-based priority eligibility (fit, or an active administrator override of an exclusion), the
// account-scope suppression and the latest override decision. No model is involved.

/** Priority eligibility from the stored fit and any active override (FR-030). */
export function priorityEligibleWithOverride(fit: FitStatus, overrideActive: boolean): boolean {
  if (priorityEligibility(fit).eligible) return true;
  return fit === "excluded" && overrideActive;
}

export function accountViewHooks(db: SqliteDatabase): AccountViewHooks {
  return {
    fit: (accountId) => {
      const { byIcp } = currentFit(db.raw, accountId);
      return Object.fromEntries(Object.entries(byIcp)) as Record<string, string>;
    },
    priorityEligible: (accountId) =>
      priorityEligibleWithOverride(
        currentFit(db.raw, accountId).fit,
        latestOverride(db.raw, accountId)?.action === "grant",
      ),
    suppressed: (accountId) => checkSuppression(db.raw, { accountId }).suppressed,
    override: (accountId) => latestOverride(db.raw, accountId),
  };
}
