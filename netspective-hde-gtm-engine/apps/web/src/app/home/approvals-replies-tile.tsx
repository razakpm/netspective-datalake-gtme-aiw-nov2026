"use client";
import { approvalsReplies } from "../../lib/dashboard-queries.js";
import { DashboardTile } from "./dashboard-tile.js";

export function ApprovalsRepliesTile({ href }: { href: string }) {
  return <DashboardTile title="Reply approvals" href={href} load={() => approvalsReplies()} />;
}
