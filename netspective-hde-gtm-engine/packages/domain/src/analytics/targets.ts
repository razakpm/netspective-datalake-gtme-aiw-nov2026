// KPI targets (FR-027, research R-10). The source targets are hypotheses until measured; each version is kept and the
// latest is current. A KPI with no target reads "to be provided".

export const TO_BE_PROVIDED = "to be provided";

/** The three targets the guardrails state (seeded, status hypothesis). */
export const SEEDED_TARGETS = [
  { key: "offer1.booked_to_held", value: 70 },
  { key: "offer1.held_to_scoping", value: 30 },
  { key: "offer1.request_to_held", value: 60 },
] as const;

export const TARGET_STATUS = ["hypothesis", "measured", "replaced"] as const;
export interface TargetVersion {
  kpiKey: string;
  versionNo: number;
  value: number;
  status: (typeof TARGET_STATUS)[number];
  source: string;
  note: string | null;
  reviewedAt: string;
}

/** The current (highest-version) target of a KPI, or null (to be provided). */
export function currentTarget(
  kpiKey: string,
  versions: readonly TargetVersion[],
): TargetVersion | null {
  let best: TargetVersion | null = null;
  for (const v of versions) {
    if (v.kpiKey === kpiKey && (best === null || v.versionNo > best.versionNo)) best = v;
  }
  return best;
}
