"use client";
import { approvalsCampaigns } from "../../lib/dashboard-queries.js";
import { DashboardTile } from "./dashboard-tile.js";

export function ApprovalsCampaignsTile({ href }: { href: string }) {
  return <DashboardTile title="Campaign approvals" href={href} load={() => approvalsCampaigns()} />;
}
