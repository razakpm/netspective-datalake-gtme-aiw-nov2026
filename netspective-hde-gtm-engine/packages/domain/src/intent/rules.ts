import { z } from "zod";
import { FIT_STATUSES } from "../icp/types.js";
import { BUYING_STAGES, INTENT_BANDS, NBA_ACTIONS, URGENCIES } from "./actions.js";
import raw from "./rules.json" with { type: "json" };

// The versioned rule data `intent-rules-1` (research R-03 to R-07, R-09). Every value is a labelled
// hypothesis (open question #60). Parsed strictly so a malformed edit fails at load, not mid-evaluation.

export const RULE_IDS = [
  "always_do_nothing",
  "icp_excluded",
  "icp_unknown",
  "low_confidence",
  "target_not_contactable",
  "no_contact",
  "offer_full",
  "offer_not_in_force",
  "icp_offer_mismatch",
  "offer_not_routed",
  "sql_not_met",
  "nothing_to_alert",
  "no_qualification",
  "nothing_to_suppress",
  "already_disqualified",
  "rejected_recently",
] as const;
export type RuleId = (typeof RULE_IDS)[number];

const days = z.number().int().min(0).max(3650);
const points = (keys: readonly string[]) =>
  z.object(Object.fromEntries(keys.map((k) => [k, z.number().int().min(0).max(100)]))).strict();

export const IntentRulesSchema = z
  .object({
    version: z.string().regex(/^intent-rules-\d+$/),
    hypothesis: z.string(),
    confidence: z.object({ freshnessDays: days }).strict(),
    stageOrder: z.array(z.enum(BUYING_STAGES)).length(BUYING_STAGES.length),
    ruleOrder: z.array(z.enum(RULE_IDS)).length(RULE_IDS.length),
    /**
     * Offers that deliver no sessions (Offer 5 is a download), so a missing capacity limit does not remove them;
     * constitution XIII names Offer 5 as the alternative when a session offer is full. A full one still is removed.
     */
    noCapacityNeeded: z.array(z.string().min(1)),
    fallbackOrder: z.array(z.enum(NBA_ACTIONS)).min(1),
    urgency: z
      .object({ buyerPainDays: days, interestedReplyDays: days, recentEngagementDays: days })
      .strict(),
    reviewDays: z.object({ high: days, normal: days, low: days }).strict(),
    rejectCooldownDays: days,
    snoozeMaxDays: days,
    batchSeconds: days,
    score: z
      .object({
        band: points(INTENT_BANDS),
        stage: points(BUYING_STAGES),
        urgency: points(URGENCIES),
        fit: points(FIT_STATUSES),
      })
      .strict(),
  })
  .strict()
  .refine((r) => new Set(r.stageOrder).size === r.stageOrder.length, "stageOrder repeats")
  .refine((r) => new Set(r.ruleOrder).size === r.ruleOrder.length, "ruleOrder repeats")
  .refine((r) => r.fallbackOrder.at(-1) === "do_nothing", "the fallback ends with do_nothing");

export type IntentRules = z.infer<typeof IntentRulesSchema>;

export function parseIntentRules(value: unknown): IntentRules {
  return IntentRulesSchema.parse(value);
}

/** The rule set in force (`intent-rules-1`). */
export const INTENT_RULES_V1: IntentRules = parseIntentRules(raw);
