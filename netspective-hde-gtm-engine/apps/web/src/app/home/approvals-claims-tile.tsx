"use client";
import { approvalsClaims } from "../../lib/dashboard-queries.js";
import { DashboardTile } from "./dashboard-tile.js";

export function ApprovalsClaimsTile({ href }: { href: string }) {
  return <DashboardTile title="Claim approvals" href={href} load={() => approvalsClaims()} />;
}
