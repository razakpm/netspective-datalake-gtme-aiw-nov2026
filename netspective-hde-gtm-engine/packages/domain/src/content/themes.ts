// Example content themes (feature 009, spec FR-004 and Assumptions). HYPOTHESES to test, drawn from the
// offers and the positioning in the guardrails, not claims. A theme only pre-fills the form: it is never a
// source, and an opportunity still needs a validated problem or a signal cluster behind it.

export interface ContentTheme {
  key: string;
  label: string;
  /** A starting substantive point the operator edits. */
  point: string;
  status: "hypothesis";
}

export const CONTENT_THEMES: readonly ContentTheme[] = [
  {
    key: "sender_onboarding_friction",
    label: "Sender onboarding friction",
    point: "Where sender onboarding slows, and what an integration lead can check first.",
    status: "hypothesis",
  },
  {
    key: "ig_change_churn",
    label: "Implementation-guide change churn",
    point: "How an implementation guide change turns into rework for every connected sender.",
    status: "hypothesis",
  },
  {
    key: "stalled_pilot_input_traceability",
    label: "Stalled pilot input traceability",
    point: "Why an AI pilot stalls when nobody can trace which inputs fed it.",
    status: "hypothesis",
  },
  {
    key: "ccda_to_fhir_mapping",
    label: "CCDA-to-FHIR mapping decisions",
    point: "The mapping decisions that decide whether converted records can be trusted.",
    status: "hypothesis",
  },
];

export const themeByKey = (key: string): ContentTheme | undefined =>
  CONTENT_THEMES.find((t) => t.key === key);
