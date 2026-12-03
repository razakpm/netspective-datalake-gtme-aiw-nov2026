// Campaign kind and state moves (feature 009, research R-07, data-model "State transitions"). Pure.

export type CampaignState =
  "draft" | "awaiting_approval" | "approved" | "sending" | "completed" | "cancelled";
export type CampaignKind = "first_time" | "repeat";

/** No earlier campaign for the same offer and ICP that started sending makes this one `first_time`. */
export function campaignKind(
  previous: readonly { offerId: string; icpKey: string; state: CampaignState }[],
  offerId: string,
  icpKey: string,
): CampaignKind {
  return previous.some(
    (p) =>
      p.offerId === offerId &&
      p.icpKey === icpKey &&
      (p.state === "sending" || p.state === "completed"),
  )
    ? "repeat"
    : "first_time";
}

const MOVES: Record<CampaignState, readonly CampaignState[]> = {
  draft: ["awaiting_approval", "approved", "cancelled"],
  awaiting_approval: ["approved", "draft", "cancelled"],
  approved: ["sending", "draft", "cancelled"],
  sending: ["completed"],
  completed: [],
  cancelled: [],
};

export function campaignTransitionAllowed(from: CampaignState, to: CampaignState): boolean {
  return MOVES[from].includes(to);
}
