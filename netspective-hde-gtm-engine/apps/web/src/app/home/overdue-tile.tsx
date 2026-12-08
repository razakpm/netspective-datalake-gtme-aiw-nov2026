"use client";
import { overdue } from "../../lib/dashboard-queries.js";
import { DashboardTile } from "./dashboard-tile.js";

/** Scoping past the five-business-day target needs qualification.read; open actions past review need intent.read. */
export function OverdueTile({
  href,
  permissions,
}: {
  href: string;
  permissions: readonly string[];
}) {
  const parts = {
    scoping: permissions.includes("qualification.read"),
    actions: permissions.includes("intent.read"),
  };
  return (
    <DashboardTile
      title="Overdue follow-ups"
      href={href}
      load={() => overdue(undefined, undefined, undefined, parts)}
    />
  );
}
