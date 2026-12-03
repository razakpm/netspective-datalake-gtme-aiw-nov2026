import type { Tx } from "@gtm/db";
import { statementsOf, type ContentCheckContext, type Parts } from "@gtm/domain";
import { checkText, claimUsable, currentPhraseList, getClaim } from "../claims/index.js";

// Builds the data the pure content checks read (feature 009, research R-04): the feature 005 checker's
// flags per statement, the linked claims as they are now, and whether the call-to-action offer is open.

export function checkContext(
  tx: Tx,
  parts: Parts,
  now: Date,
  offerAvailable: boolean,
  accountNames: readonly string[] = [],
): ContentCheckContext {
  const at = now.toISOString();
  const claims: Record<string, { text: string; usable: boolean } | undefined> = {};
  for (const { statement } of statementsOf(parts)) {
    if (!statement.claimId || statement.claimId in claims) continue;
    const c = getClaim(tx, statement.claimId);
    claims[statement.claimId] = c ? { text: c.text, usable: claimUsable(tx, c, at) } : undefined;
  }
  return {
    lint: (text) => checkText(tx, text, at).matches,
    phraseListVersion: currentPhraseList(tx).version,
    claims,
    offerAvailable,
    accountNames,
  };
}
