"use client";
import { capacity } from "../../lib/dashboard-queries.js";
import { DashboardTile } from "./dashboard-tile.js";

export function CapacityTile({ href }: { href: string }) {
  return <DashboardTile title="Capacity" href={href} load={() => capacity()} />;
}
