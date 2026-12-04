// The timestamp window for webhook deliveries (feature 010, research R-03; feature 001 FR-030). Pure.

export type WindowResult = "ok" | "stale" | "future" | "invalid";

export function withinWindow(
  timestamp: string | number,
  now: Date,
  windowSeconds: number,
): WindowResult {
  const at = typeof timestamp === "number" ? timestamp * 1000 : Date.parse(timestamp);
  if (!Number.isFinite(at)) return "invalid";
  const delta = now.getTime() - at;
  if (delta > windowSeconds * 1000) return "stale";
  if (-delta > windowSeconds * 1000) return "future";
  return "ok";
}
