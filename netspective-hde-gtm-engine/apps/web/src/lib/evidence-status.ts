// Evidence label mapping (feature 013, ui-contracts section 3). Pure. The only stored status that yields
// "AI hypothesis" is `ai_hypothesis`; everything not confirmed or observed is "Unconfirmed" with a qualifier.

export type EvidenceLabel = "AI hypothesis" | "Buyer-confirmed" | "Observed" | "Unconfirmed";
export interface EvidenceDisplay {
  label: EvidenceLabel;
  qualifier: string | undefined;
}

const make = (label: EvidenceLabel, qualifier?: string): EvidenceDisplay => ({ label, qualifier });

export function evidenceLabel(status: string | null | undefined): EvidenceDisplay {
  switch (status) {
    case "buyer_confirmed":
      return make("Buyer-confirmed");
    case "observed":
      return make("Observed");
    case "ai_hypothesis":
      return make("AI hypothesis");
    case "derived_interpretation":
      return make("Unconfirmed", "derived interpretation");
    case "unverified_assumption":
      return make("Unconfirmed", "unverified assumption");
    case "contradictory":
      return make("Unconfirmed", "contradicted");
    default:
      return make("Unconfirmed", "no status stored");
  }
}

export function qualificationFactLabel(status: string | null | undefined): EvidenceDisplay {
  if (status === "confirmed") return make("Buyer-confirmed");
  if (status === "hypothesised") return make("Unconfirmed", "unverified assumption");
  return make("Unconfirmed", "no status stored");
}

export function replyExtractLabel(status: string | null | undefined): EvidenceDisplay {
  if (status === "confirmed") return make("Buyer-confirmed");
  if (status === "suggested") return make("AI hypothesis");
  return make("Unconfirmed", "no status stored");
}

const STRENGTH: Record<EvidenceLabel, number> = {
  "Buyer-confirmed": 3,
  Observed: 2,
  "AI hypothesis": 1,
  Unconfirmed: 0,
};

/** The weakest label among the statuses (the one a derived value must carry). Empty means no status stored. */
export function weakestStatus(statuses: ReadonlyArray<string | null | undefined>): EvidenceDisplay {
  let weakest: EvidenceDisplay | undefined;
  for (const s of statuses) {
    const d = evidenceLabel(s);
    if (!weakest || STRENGTH[d.label] < STRENGTH[weakest.label]) weakest = d;
  }
  return weakest ?? make("Unconfirmed", "no status stored");
}
