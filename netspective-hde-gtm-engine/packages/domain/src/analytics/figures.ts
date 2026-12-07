import { businessDaysBetween } from "../qualification/scoping.js";

// The arithmetic behind every analytics figure (FR-024, FR-028, research R-09). Pure and deterministic: no model,
// no I/O. A zero denominator reads "not applicable"; a figure with no facts at all reads "no data".

export type Display = "value" | "no_data" | "not_applicable";
export interface Measured {
  value: number | null;
  display: Display;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** `numerator` out of `denominator` as a percentage with one decimal; not applicable when the denominator is zero. */
export function percentOf(numerator: number, denominator: number): Measured {
  if (denominator <= 0) return { value: null, display: "not_applicable" };
  return { value: round1((numerator / denominator) * 100), display: "value" };
}

/** A count: "no data" when the period holds no facts at all, otherwise the count (a true zero is shown as 0). */
export function countDisplay(count: number, hasFacts: boolean): Measured {
  return hasFacts ? { value: count, display: "value" } : { value: null, display: "no_data" };
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** Calendar hours between two ISO times, to one decimal. */
export function hoursBetween(from: string, to: string): number {
  return round1((Date.parse(to) - Date.parse(from)) / 3_600_000);
}

// Feature 008 already defines the business-day count (Monday to Friday); it is reused, not duplicated.
export { businessDaysBetween };

/** The scoping call is on or after the session and within `days` business days of it. */
export const withinBusinessDays = (heldOn: string, scopedOn: string, days: number): boolean =>
  scopedOn >= heldOn && businessDaysBetween(heldOn, scopedOn) <= days;
