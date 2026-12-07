import type { Tx } from "@gtm/db";
import { lintText, qualificationTextProblems } from "@gtm/domain";
import { CatalogueRefusal, guardFreeText } from "../../platform/catalogue.js";
import { currentPhraseList } from "../claims/index.js";

// The text checks every free text of feature 012 passes (notes, feedback, observations, rationale; spec FR-022):
// the PHI guard first (a violation refuses the whole entry, audited with rule ids only), then feature 005's
// restricted-phrase list ("AI-ready", outcome claims), then the wording check for a price, staffing, service
// level, warranty or guarantee. Nothing is echoed back and nothing is stored when a check refuses.
// Exported for the `analytics` module.

type Parts = Record<string, string | undefined | null>;

const given = (parts: Parts): Record<string, string> =>
  Object.fromEntries(
    Object.entries(parts).filter(([, v]) => typeof v === "string" && v.length > 0),
  ) as Record<string, string>;

/** The refusal codes for the restricted-phrase and wording checks, without the PHI guard. */
export function freeTextProblems(tx: Tx, parts: Parts): string[] {
  const texts = Object.values(given(parts));
  if (texts.length === 0) return [];
  const codes = new Set<string>();
  const rules = currentPhraseList(tx).rules;
  if (texts.some((t) => lintText(t, { rules }).length > 0)) codes.add("restricted_phrase");
  for (const p of qualificationTextProblems(texts)) codes.add(p);
  return [...codes];
}

/** Refuse (422, `phi_guard`, `restricted_phrase` or a wording code) when any text fails; otherwise return. */
export function checkFreeText(tx: Tx, parts: Parts): void {
  const texts = given(parts);
  if (Object.keys(texts).length === 0) return;
  guardFreeText(texts);
  const codes = freeTextProblems(tx, texts);
  if (codes.length > 0) {
    throw new CatalogueRefusal(
      422,
      "Text refused",
      codes,
      [],
      "That text states something this record may not hold: a restricted claim, a price, staffing, a service level, a warranty or a guarantee.",
    );
  }
}
