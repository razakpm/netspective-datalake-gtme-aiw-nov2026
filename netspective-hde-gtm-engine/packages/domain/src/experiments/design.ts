import { z } from "zod";

// Feature 012 experiment design and pass bar (FR-010, FR-011, research R-07). Every threshold, target and
// phase length is a labelled hypothesis (open question #61).

export const PASS_BAR_CRITERIA = [
  "sessions_held",
  "delay_and_owner",
  "agree_to_scoping",
  "funding_path",
] as const;
export type PassBarCriterion = (typeof PASS_BAR_CRITERIA)[number];
export const CRITERION_STATES = ["met", "not_met", "incomplete"] as const;
export type CriterionState = (typeof CRITERION_STATES)[number];
export const TARGET_STATUSES = ["hypothesis", "measured", "replaced"] as const;
export const EXPERIMENT_PHASES = ["prep", "contact", "evaluate"] as const;

const day = z.number().int().min(1).max(90);
const range = z
  .object({
    min: z.number().int().min(0),
    max: z.number().int().min(0),
    status: z.enum(TARGET_STATUSES),
  })
  .strict()
  .refine((r) => r.min <= r.max, { message: "min must not exceed max" });

export const ExperimentDesignSchema = z
  .object({
    phases: z
      .array(
        z
          .object({
            key: z.enum(EXPERIMENT_PHASES),
            fromDay: day,
            toDay: day,
            label: z.string().min(1).max(100),
          })
          .strict()
          .refine((p) => p.fromDay <= p.toDay, { message: "a phase cannot end before it starts" }),
      )
      .min(1)
      .max(3),
    contactTarget: range,
    sessionTarget: range,
    interviewScript: z
      .object({
        text: z.string().min(1).max(300),
        status: z.enum(["input_required", "provided"]),
      })
      .strict(),
    windowDays: z.number().int().min(1).max(90),
  })
  .strict();
export type ExperimentDesign = z.infer<typeof ExperimentDesignSchema>;

export const PassBarSchema = z
  .object({
    criteria: z
      .array(
        z
          .object({
            key: z.enum(PASS_BAR_CRITERIA),
            threshold: z.number().int().min(1).max(1000),
            status: z.enum(TARGET_STATUSES),
          })
          .strict(),
      )
      .length(PASS_BAR_CRITERIA.length)
      .refine((cs) => new Set(cs.map((c) => c.key)).size === cs.length, {
        message: "each criterion appears once",
      }),
  })
  .strict();
export type PassBar = z.infer<typeof PassBarSchema>;

/** The seeded "Offer 1 two-week validation" (FR-011). The script is a placeholder (open question #3). */
export const OFFER1_EXPERIMENT = {
  key: "offer1-two-week-validation",
  name: "Offer 1 two-week validation",
  hypothesis:
    "Hypothesis: Offer 1 can be validated with ICP 1 buyers in two weeks, with at least five held sessions.",
  design: {
    phases: [
      { key: "prep", fromDay: 1, toDay: 3, label: "Prepare the cohort and the script" },
      { key: "contact", fromDay: 3, toDay: 10, label: "Contact buyers and book sessions" },
      { key: "evaluate", fromDay: 10, toDay: 14, label: "Hold sessions and evaluate" },
    ],
    contactTarget: { min: 15, max: 20, status: "hypothesis" },
    sessionTarget: { min: 5, max: 6, status: "hypothesis" },
    interviewScript: {
      text: "Buyer Review question set — input required",
      status: "input_required",
    },
    windowDays: 14,
  },
  passBar: {
    criteria: [
      { key: "sessions_held", threshold: 5, status: "hypothesis" },
      { key: "delay_and_owner", threshold: 3, status: "hypothesis" },
      { key: "agree_to_scoping", threshold: 2, status: "hypothesis" },
      { key: "funding_path", threshold: 1, status: "hypothesis" },
    ],
  },
} as const satisfies {
  key: string;
  name: string;
  hypothesis: string;
  design: ExperimentDesign;
  passBar: PassBar;
};
