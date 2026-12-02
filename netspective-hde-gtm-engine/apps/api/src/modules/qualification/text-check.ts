import { qualificationTextProblems } from "@gtm/domain";
import { CatalogueRefusal, guardFreeText } from "../../platform/catalogue.js";

// The text checks every qualification and scope text passes (feature 008, spec FR-022, FR-029): the PHI
// guard first (a violation refuses the whole entry and is audited with rule ids only), then the wording
// check for a price, staffing, service level, warranty or guarantee (refused with its code). Nothing is
// echoed back and nothing is stored when a check refuses.

export function checkTexts(parts: Record<string, string | undefined | null>): void {
  const given = Object.fromEntries(
    Object.entries(parts).filter(([, v]) => typeof v === "string" && v.length > 0),
  ) as Record<string, string>;
  if (Object.keys(given).length === 0) return;
  guardFreeText(given);
  const problems = qualificationTextProblems(Object.values(given));
  if (problems.length > 0) {
    throw new CatalogueRefusal(
      422,
      "Text refused",
      problems,
      [],
      "That text states something this record may not hold: a price, staffing, a service level, a warranty or a guarantee.",
    );
  }
}

/** The words inside a fact value: a name, a role or text. */
export function valueTexts(value: unknown): Record<string, string> {
  if (typeof value !== "object" || value === null) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string" && ["name", "role", "inferredRole", "text"].includes(k))
      out[`value.${k}`] = v;
  }
  return out;
}
