import { isClosingStage, stageIndex, STAGES, type OpenStage, type Stage } from "./stages.js";

// Forward-only automatic advance (FR-003, FR-006, FR-007, research R-02). Pure.

export interface StageEntry {
  fromStage: Stage;
  toStage: Stage;
  /** `inferred` for a skipped stage; `auto` or `backfilled` for the stage an event reached. */
  mode: "auto" | "inferred" | "backfilled";
}

/**
 * The history entries an event adds: each target ahead of the current stage, lowest first, with the stages
 * skipped on the way written as `inferred`. A target at or behind the current stage, and any event on a closed
 * opportunity, add nothing. `backfilled` marks the stage entries (not the inferred ones) of events before go-live.
 */
export function advance(
  current: Stage,
  targets: readonly OpenStage[],
  options: { backfilled?: boolean } = {},
): StageEntry[] {
  if (isClosingStage(current)) return [];
  const reached = options.backfilled ? "backfilled" : "auto";
  const entries: StageEntry[] = [];
  let cursor: Stage = current;
  for (const target of [...new Set(targets)].sort((a, b) => stageIndex(a) - stageIndex(b))) {
    if (stageIndex(target) <= stageIndex(cursor)) continue;
    for (let i = stageIndex(cursor) + 1; i < stageIndex(target); i++) {
      const skipped = STAGES[i] as Stage;
      entries.push({ fromStage: cursor, toStage: skipped, mode: "inferred" });
      cursor = skipped;
    }
    entries.push({ fromStage: cursor, toStage: target, mode: reached });
    cursor = target;
  }
  return entries;
}
