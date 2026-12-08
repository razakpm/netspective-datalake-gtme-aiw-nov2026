// Which dashboard tiles a person sees (feature 013, ui-contracts section 2). The choice is a pure function of
// the person's rights, so the server page and the tests use the same rule; the API still enforces each read.

export type TileKey =
  | "nba"
  | "approvals_campaigns"
  | "approvals_claims"
  | "approvals_replies"
  | "approvals_signals"
  | "workshops_week"
  | "capacity"
  | "overdue"
  | "experiment";

export interface TileDef {
  key: TileKey;
  title: string;
  /** The person needs at least one of these rights. */
  reads: readonly string[];
  /** The destination for the person's rights (always a route they may open). */
  href: (permissions: readonly string[]) => string;
}

export const TILES: readonly TileDef[] = [
  {
    key: "nba",
    title: "Next best actions",
    reads: ["intent.read"],
    href: () => "/next-best-actions",
  },
  {
    key: "approvals_campaigns",
    title: "Campaign approvals",
    reads: ["campaigns.read"],
    href: () => "/campaigns/approvals",
  },
  {
    key: "approvals_claims",
    title: "Claim approvals",
    reads: ["claims.read"],
    href: () => "/claims",
  },
  {
    key: "approvals_replies",
    title: "Reply approvals",
    reads: ["replies.read"],
    href: () => "/replies",
  },
  {
    key: "approvals_signals",
    title: "Signals to review",
    reads: ["signals.read"],
    href: () => "/signals",
  },
  {
    key: "workshops_week",
    title: "Workshops this week",
    reads: ["workshops.read"],
    href: () => "/workshops",
  },
  { key: "capacity", title: "Capacity", reads: ["offers.read"], href: () => "/offers" },
  {
    key: "overdue",
    title: "Overdue follow-ups",
    reads: ["qualification.read", "intent.read"],
    href: (p) => (p.includes("qualification.read") ? "/qualifications" : "/next-best-actions"),
  },
  {
    key: "experiment",
    title: "Experiment status",
    reads: ["experiments.read"],
    href: () => "/experiments",
  },
];

export function tilesFor(permissions: readonly string[]): TileDef[] {
  const held = new Set(permissions);
  return TILES.filter((t) => t.reads.some((r) => held.has(r)));
}
