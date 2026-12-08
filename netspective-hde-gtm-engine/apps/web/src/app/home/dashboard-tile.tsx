"use client";
import { useEffect, useState } from "react";
import { StatTile, type TileState } from "../../components/data/stat-tile.js";
import type { TileResult } from "../../lib/dashboard-queries.js";

/** One tile loads on its own: another tile failing, or never answering, does not change this one. */
export function DashboardTile({
  title,
  href,
  load,
}: {
  title: string;
  href: string;
  load: () => Promise<TileResult>;
}) {
  const [state, setState] = useState<TileState>({ state: "loading" });
  useEffect(() => {
    let current = true;
    load().then(
      (r) =>
        current && setState({ state: "ready", count: r.count, items: r.items, capped: r.capped }),
      () => current && setState({ state: "error" }),
    );
    return () => {
      current = false;
    };
    // The loader is stable for the life of a tile.
  }, []);
  return <StatTile title={title} href={href} state={state} />;
}
