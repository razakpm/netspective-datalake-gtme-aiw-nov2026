import type { Tx } from "@gtm/db";
import { evaluateEligibility, type EligibilityResult, type FitStatus } from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { accountFacts } from "../accounts/index.js";
import {
  checkSuppression,
  contactById,
  isPersonalAddress,
  latestBasis,
  optOutsOf,
} from "../contacts/index.js";
import { currentFit } from "../icp/index.js";
import type { ConsentReader } from "../offers/index.js";
import { approvedPolicy } from "./settings.js";

// Gathers the facts the eligibility function reads (feature 009, research R-08), through the public exports
// of the modules that own them, and stores every evaluation as an `eligibility_check` row.

export function eligibilityFor(
  tx: Tx,
  consent: ConsentReader,
  who: { accountId: string; contactId: string; icpKey: string },
): EligibilityResult {
  const account = accountFacts(tx, who.accountId);
  const contact = contactById(tx, who.contactId);
  const emailHash = contact?.emailHash ?? null;
  const optOuts = optOutsOf(tx, who.contactId, emailHash);
  const suppressed = checkSuppression(tx, { contactId: who.contactId, emailHash }).suppressed;
  const fit = currentFit(tx, who.accountId);
  const icpFit = (fit.byIcp as Record<string, FitStatus | undefined>)[who.icpKey] ?? fit.fit;
  const policy = approvedPolicy(tx);
  return evaluateEligibility({
    accountSuppressed: account?.suppressed ?? true,
    // An email opt-out also writes a suppression; it is reported once, as the opt-out.
    contactSuppressed: suppressed && optOuts.length === 0,
    optOuts,
    consent: consent.latest({ contactId: who.contactId, emailHash }),
    permittedBasis: latestBasis(tx, who.contactId) !== null,
    fit: icpFit,
    personalEmail: contact?.businessEmail ? isPersonalAddress(tx, contact.businessEmail) : false,
    erased: !contact || contact.erasedAt !== null,
    country: account?.country ?? null,
    coveredJurisdictions: policy?.coveredJurisdictions ?? [],
  });
}

export function storeCheck(
  tx: Tx,
  recipientId: string,
  phase: "build" | "send",
  r: EligibilityResult,
  at: string,
): void {
  tx.prepare(
    `INSERT INTO eligibility_check (id, campaign_recipient_id, phase, eligible, reasons_json, checks_json, rule_version, checked_at)
     VALUES (?,?,?,?,?,?,?,?)`,
  ).run(
    uuidv7(),
    recipientId,
    phase,
    r.eligible ? 1 : 0,
    JSON.stringify(r.reasons),
    JSON.stringify(r.checks),
    r.ruleVersion,
    at,
  );
}

export function lastSendCheck(tx: Tx, recipientId: string): EligibilityResult | null {
  const row = tx
    .prepare(
      "SELECT eligible, reasons_json, checks_json, rule_version FROM eligibility_check WHERE campaign_recipient_id = ? AND phase = 'send' ORDER BY checked_at DESC, rowid DESC LIMIT 1",
    )
    .get(recipientId) as
    | { eligible: number; reasons_json: string; checks_json: string; rule_version: string }
    | undefined;
  return row
    ? {
        eligible: row.eligible === 1,
        reasons: JSON.parse(row.reasons_json),
        checks: JSON.parse(row.checks_json),
        ruleVersion: row.rule_version,
      }
    : null;
}
