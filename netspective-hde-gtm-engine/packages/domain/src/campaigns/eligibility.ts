import { priorityEligibility } from "../icp/eligibility.js";
import type { FitStatus } from "../icp/index.js";
import { hasCommunicationPermission } from "../routing/eligibility.js";
import { ELIGIBILITY_REASONS, type EligibilityReason } from "../events/feature009.js";

// Recipient eligibility (feature 009, research R-08): one pure, ordered, versioned function, run when a
// recipient is added or re-evaluated and again immediately before sending. Every rule runs and every reason
// that applies is listed in the fixed order. There is no input through which a person or an assistant can
// turn a reason off.

export const ELIGIBILITY_RULE_VERSION = "eligibility-1";

export interface EligibilityFacts {
  accountSuppressed: boolean;
  /** A feature 002 suppression on the contact or its email hash that is not one of its email opt-outs. */
  contactSuppressed: boolean;
  /** The contact's email opt-outs (email_optout rows), any kind. */
  optOuts: readonly { kind: "unsubscribe" | "hard_bounce" | "complaint"; recordedAt: string }[];
  /** The latest consent record for the contact or its email hash. */
  consent: "given" | "not_given" | "none";
  consentRecordedAt?: string | null;
  /** A recorded source and permitted-use basis (feature 002). */
  permittedBasis: boolean;
  fit: FitStatus;
  fitRecordedAt?: string | null;
  personalEmail: boolean;
  erased: boolean;
  /** The account's recorded country (ISO 3166-1 alpha-2), or null. */
  country: string | null;
  /** The approved email-compliance policy's covered jurisdictions. */
  coveredJurisdictions: readonly string[];
}

export interface EligibilityCheck {
  rule: EligibilityReason;
  result: "pass" | "fail";
  fact: string;
  recordedOn: string | null;
}

export interface EligibilityResult {
  eligible: boolean;
  reasons: EligibilityReason[];
  ruleVersion: string;
  checks: EligibilityCheck[];
}

const day = (iso: string | null | undefined): string | null => (iso ? iso.slice(0, 10) : null);

export function evaluateEligibility(f: EligibilityFacts): EligibilityResult {
  const optOut = (kind: EligibilityFacts["optOuts"][number]["kind"]) =>
    f.optOuts
      .filter((o) => o.kind === kind)
      .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))[0];
  const fit = priorityEligibility(f.fit);
  const unsub = optOut("unsubscribe");
  const bounce = optOut("hard_bounce");
  const complaint = optOut("complaint");
  const permitted = hasCommunicationPermission({
    consent: f.consent,
    permittedBasis: f.permittedBasis,
  });
  const covered = f.country !== null && f.coveredJurisdictions.includes(f.country);
  const failing: Record<EligibilityReason, [boolean, string, string | null]> = {
    account_suppressed: [f.accountSuppressed, `account suppressed: ${f.accountSuppressed}`, null],
    contact_suppressed: [f.contactSuppressed, `contact suppressed: ${f.contactSuppressed}`, null],
    unsubscribed: [
      Boolean(unsub),
      unsub ? "unsubscribed" : "no unsubscribe",
      day(unsub?.recordedAt),
    ],
    permission_refused: [
      !permitted,
      `consent: ${f.consent}; basis recorded: ${f.permittedBasis}`,
      day(f.consentRecordedAt),
    ],
    account_excluded: [
      !fit.eligible && fit.code === "account_excluded",
      `fit: ${f.fit}`,
      day(f.fitRecordedAt),
    ],
    fit_not_priority: [
      !fit.eligible && fit.code === "fit_not_priority",
      `fit: ${f.fit}`,
      day(f.fitRecordedAt),
    ],
    personal_email: [f.personalEmail, `personal address: ${f.personalEmail}`, null],
    contact_erased: [f.erased, `erased: ${f.erased}`, null],
    hard_bounce: [
      Boolean(bounce),
      bounce ? "hard bounce recorded" : "no hard bounce",
      day(bounce?.recordedAt),
    ],
    complaint: [
      Boolean(complaint),
      complaint ? "complaint recorded" : "no complaint",
      day(complaint?.recordedAt),
    ],
    jurisdiction_not_covered: [
      !covered,
      `country: ${f.country ?? "unknown"}; covered: ${f.coveredJurisdictions.join(",") || "none"}`,
      null,
    ],
  };
  const checks = ELIGIBILITY_REASONS.map((rule) => {
    const [fails, fact, recordedOn] = failing[rule];
    return { rule, result: fails ? ("fail" as const) : ("pass" as const), fact, recordedOn };
  });
  const reasons = checks.filter((c) => c.result === "fail").map((c) => c.rule);
  return { eligible: reasons.length === 0, reasons, ruleVersion: ELIGIBILITY_RULE_VERSION, checks };
}
