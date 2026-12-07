// The KPI definitions `analytics-kpis-1` (FR-023, FR-025, research R-09): fact kinds, funnel steps, named conversions
// and groups. All are labelled hypotheses (open question #61). A funnel step counts distinct accounts whose first fact
// of that kind falls in the period; a conversion is the share of the previous step's accounts that reached the step.

export const KPI_DEFINITIONS_VERSION = "analytics-kpis-1";

export const FACT_KINDS = [
  "icp_fit",
  "account_researched",
  "hypothesis_created",
  "hypothesis_validated",
  "message_sent",
  "message_replied",
  "lead_magnet_downloaded",
  "offer_recommended",
  "offer_requested",
  "invite_accepted",
  "workshop_booked",
  "workshop_held",
  "workshop_no_show",
  "findings_recorded",
  "findings_delay_owner",
  "problem_validated",
  "economic_buyer_identified",
  "funding_path_confirmed",
  "sql_met",
  "scope_requested",
  "scoping_call",
  "proposal_sent",
  "opportunity_created",
  "stage_changed",
  "outcome_recorded",
  "outcome_corrected",
  "outcome_won",
  "nba_decided",
] as const;
export type FactKind = (typeof FACT_KINDS)[number];

export interface FunnelStep {
  key: string;
  label: string;
  definition: string;
}
export interface FunnelDefinition {
  key: "offer1" | "offer6" | "offer5";
  /** The offer id the funnel counts (the view filters on it). */
  offerKey: string;
  label: string;
  steps: readonly FunnelStep[];
}

const step = (key: string, label: string, definition: string): FunnelStep => ({
  key,
  label,
  definition,
});

export const FUNNELS: Record<"offer1" | "offer6" | "offer5", FunnelDefinition> = {
  offer1: {
    key: "offer1",
    offerKey: "offer-1",
    label: "Offer 1",
    steps: [
      step(
        "invited",
        "Invited",
        "Accounts sent a message in an Offer 1 campaign, or with an accepted Offer 1 invitation.",
      ),
      step("requested", "Requested", "Accounts that requested an Offer 1 session."),
      step("booked", "Booked", "Accounts with an Offer 1 session booked."),
      step("held", "Held", "Accounts with an Offer 1 session held."),
      step(
        "delay_owner",
        "Delay and owner named",
        "Accounts whose finalised findings name a delay with an owner, confirmed.",
      ),
      step(
        "economic_buyer",
        "Economic buyer identified",
        "Accounts where the economic buyer was identified.",
      ),
      step(
        "funding_path",
        "Funding path confirmed",
        "Accounts where a funding path was confirmed.",
      ),
      step("scoping", "Scoping", "Accounts with a scope request or a scoping call."),
      step("proposal", "Proposal", "Accounts whose opportunity reached a proposal."),
      step("won", "Won", "Accounts whose opportunity was won."),
    ],
  },
  offer6: {
    key: "offer6",
    offerKey: "offer-6",
    label: "Offer 6",
    steps: [
      step(
        "invited",
        "Invited",
        "Accounts sent a message in an Offer 6 campaign, or with an accepted Offer 6 invitation.",
      ),
      step("requested", "Requested", "Accounts that requested an Offer 6 session."),
      step("booked", "Booked", "Accounts with an Offer 6 session booked."),
      step("held", "Held", "Accounts with an Offer 6 session held."),
      step("go_no_go", "Go / no-go given", "Accounts whose Offer 6 findings were recorded."),
      step(
        "sql_met",
        "SQL rule met",
        "Accounts where owner, economic buyer and budget owner are confirmed (the SQL rule is met).",
      ),
      step("scoping", "Scoping", "Accounts with a scope request or a scoping call."),
      step("proposal", "Input Audit proposal", "Accounts whose opportunity reached a proposal."),
      step("won", "Won", "Accounts whose opportunity was won."),
    ],
  },
  offer5: {
    key: "offer5",
    offerKey: "offer-5",
    label: "Offer 5",
    steps: [
      step(
        "downloaded",
        "Downloads",
        "Accounts that downloaded the lead magnet. A download is never qualified.",
      ),
      step(
        "routed",
        "Routed",
        "Downloading accounts recommended to Offer 1 or Offer 6 afterwards.",
      ),
      step(
        "requested",
        "Session requested",
        "Downloading accounts that later requested a session (also counted once in that offer's own funnel).",
      ),
      step("held", "Session held", "Downloading accounts with a session held afterwards."),
    ],
  },
};

export const funnelStepKeys = (funnel: "offer1" | "offer6" | "offer5"): string[] =>
  FUNNELS[funnel].steps.map((s) => s.key);

/** The conversions that carry the source targets (research R-10). */
export const NAMED_CONVERSIONS = [
  {
    key: "offer1.booked_to_held",
    funnel: "offer1",
    from: "booked",
    to: "held",
    label: "Offer 1: booked to held",
  },
  {
    key: "offer1.held_to_scoping",
    funnel: "offer1",
    from: "held",
    to: "scoping",
    label: "Offer 1: held to scoping",
  },
  {
    key: "offer1.request_to_held",
    funnel: "offer1",
    from: "requested",
    to: "held",
    label: "Offer 1: request to held",
  },
] as const;

export const KPI_GROUPS = [
  { key: "icp_acquisition", label: "ICP and acquisition" },
  { key: "offer1", label: "Offer 1 funnel" },
  { key: "offer6", label: "Offer 6 funnel" },
  { key: "offer5", label: "Offer 5 funnel" },
  { key: "pipeline", label: "Pipeline and qualification" },
  { key: "operations", label: "Operations" },
] as const;
export type KpiGroupKey = (typeof KPI_GROUPS)[number]["key"];

/** The offer filter values the API accepts, and the offer id each stands for. */
export const OFFER_FILTERS = {
  all: null,
  offer_1: "offer-1",
  offer_5: "offer-5",
  offer_6: "offer-6",
} as const;
export type OfferFilter = keyof typeof OFFER_FILTERS;
export const ICP_FILTERS = { all: null, icp_1: "icp1", icp_2: "icp2" } as const;
export type IcpFilter = keyof typeof ICP_FILTERS;
