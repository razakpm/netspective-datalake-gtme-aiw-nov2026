"use client";
import { nba } from "../../lib/dashboard-queries.js";
import { DashboardTile } from "./dashboard-tile.js";

export function NbaTile({ href }: { href: string }) {
  return <DashboardTile title="Next best actions" href={href} load={() => nba()} />;
}
