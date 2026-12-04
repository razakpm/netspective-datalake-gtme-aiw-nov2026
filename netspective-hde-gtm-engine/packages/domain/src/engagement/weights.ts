import WEIGHTS from "./weights.json" with { type: "json" };
import type { EngagementCategory } from "../events/feature010.js";

// Engagement weights (feature 010, research R-14): versioned data, labelled hypotheses. Each engagement event
// stores the version it was weighed with, so the history never changes when the table does.

export const ENGAGEMENT_WEIGHTS_VERSION = WEIGHTS.version;
export type EngagementKind = keyof typeof WEIGHTS.kinds;
export const ENGAGEMENT_KINDS = Object.keys(WEIGHTS.kinds) as EngagementKind[];

export interface Weight {
  category: EngagementCategory;
  strength: number;
  reliable: boolean;
}

export const isEngagementKind = (kind: string): kind is EngagementKind => kind in WEIGHTS.kinds;

export function weightOf(kind: EngagementKind): Weight {
  const w = WEIGHTS.kinds[kind];
  return { category: w.category as EngagementCategory, strength: w.strength, reliable: w.reliable };
}
