"use client";
import { approvalsSignals } from "../../lib/dashboard-queries.js";
import { DashboardTile } from "./dashboard-tile.js";

export function ApprovalsSignalsTile({ href }: { href: string }) {
  return <DashboardTile title="Signals to review" href={href} load={() => approvalsSignals()} />;
}
