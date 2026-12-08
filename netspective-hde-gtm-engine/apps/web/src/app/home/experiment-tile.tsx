"use client";
import { experimentStatus } from "../../lib/dashboard-queries.js";
import { DashboardTile } from "./dashboard-tile.js";

export function ExperimentTile({ href }: { href: string }) {
  return <DashboardTile title="Experiment status" href={href} load={() => experimentStatus()} />;
}
