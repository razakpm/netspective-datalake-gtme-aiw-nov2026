"use client";
import type { ReactNode } from "react";
import { EmptyState } from "../../components/shell/EmptyState.js";
import { ApprovalsCampaignsTile } from "./approvals-campaigns-tile.js";
import { ApprovalsClaimsTile } from "./approvals-claims-tile.js";
import { ApprovalsRepliesTile } from "./approvals-replies-tile.js";
import { ApprovalsSignalsTile } from "./approvals-signals-tile.js";
import { CapacityTile } from "./capacity-tile.js";
import { ExperimentTile } from "./experiment-tile.js";
import { NbaTile } from "./nba-tile.js";
import { OverdueTile } from "./overdue-tile.js";
import { WorkshopsWeekTile } from "./workshops-week-tile.js";
import { tilesFor, type TileKey } from "./tiles.js";

/** The tiles the person's rights allow, each loading by itself. */
export function HomeTiles({ permissions }: { permissions: readonly string[] }) {
  const render: Record<TileKey, (href: string) => ReactNode> = {
    nba: (href) => <NbaTile href={href} />,
    approvals_campaigns: (href) => <ApprovalsCampaignsTile href={href} />,
    approvals_claims: (href) => <ApprovalsClaimsTile href={href} />,
    approvals_replies: (href) => <ApprovalsRepliesTile href={href} />,
    approvals_signals: (href) => <ApprovalsSignalsTile href={href} />,
    workshops_week: (href) => <WorkshopsWeekTile href={href} />,
    capacity: (href) => <CapacityTile href={href} />,
    overdue: (href) => <OverdueTile href={href} permissions={permissions} />,
    experiment: (href) => <ExperimentTile href={href} />,
  };
  const tiles = tilesFor(permissions);
  if (tiles.length === 0)
    return (
      <EmptyState
        what="dashboard tiles"
        hint="Use the navigation to open the screens you can read."
      />
    );
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {tiles.map((t) => (
        <div key={t.key}>{render[t.key](t.href(permissions))}</div>
      ))}
    </div>
  );
}
