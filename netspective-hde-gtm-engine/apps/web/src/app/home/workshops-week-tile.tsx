"use client";
import { workshopsThisWeek } from "../../lib/dashboard-queries.js";
import { DashboardTile } from "./dashboard-tile.js";

export function WorkshopsWeekTile({ href }: { href: string }) {
  return <DashboardTile title="Workshops this week" href={href} load={() => workshopsThisWeek()} />;
}
