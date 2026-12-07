import { describe, expect, it } from "vitest";
import {
  businessDaysBetween,
  countDisplay,
  hoursBetween,
  median,
  percentOf,
  withinBusinessDays,
} from "../../src/analytics/index.js";

// Feature 012 (FR-024, FR-028, research R-09): the arithmetic behind every figure. Pure, identical on repeat.
describe("percentOf", () => {
  it("is a percentage with one decimal, and not applicable for a zero denominator", () => {
    expect(percentOf(1, 3)).toEqual({ value: 33.3, display: "value" });
    expect(percentOf(2, 3)).toEqual({ value: 66.7, display: "value" });
    expect(percentOf(5, 5)).toEqual({ value: 100, display: "value" });
    expect(percentOf(0, 4)).toEqual({ value: 0, display: "value" });
    expect(percentOf(0, 0)).toEqual({ value: null, display: "not_applicable" });
    expect(percentOf(3, 0)).toEqual({ value: null, display: "not_applicable" });
  });
});
describe("countDisplay", () => {
  it("shows no data when there are no facts at all, and the count (even zero) when there are facts", () => {
    expect(countDisplay(0, false)).toEqual({ value: null, display: "no_data" });
    expect(countDisplay(0, true)).toEqual({ value: 0, display: "value" });
    expect(countDisplay(7, true)).toEqual({ value: 7, display: "value" });
  });
});
describe("median", () => {
  it("is the middle value, the mean of the two middle values, and null when empty", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([7])).toBe(7);
    expect(median([])).toBeNull();
  });
});
describe("hoursBetween", () => {
  it("counts calendar hours, to one decimal", () => {
    expect(hoursBetween("2026-12-04T09:00:00.000Z", "2026-12-04T10:30:00.000Z")).toBe(1.5);
    expect(hoursBetween("2026-12-04T09:00:00.000Z", "2026-12-06T09:00:00.000Z")).toBe(48);
    expect(hoursBetween("2026-12-04T09:00:00.000Z", "2026-12-04T09:00:00.000Z")).toBe(0);
  });
});
describe("business days (Monday to Friday)", () => {
  it("counts the weekdays after the start up to and including the end", () => {
    // Thursday 2026-11-19 to Thursday 2026-11-26: Fri, Mon, Tue, Wed, Thu
    expect(businessDaysBetween("2026-11-19", "2026-11-26")).toBe(5);
    expect(businessDaysBetween("2026-11-19", "2026-11-19")).toBe(0);
    expect(businessDaysBetween("2026-11-19", "2026-11-20")).toBe(1);
    // Friday to Monday is one business day; Saturday to Sunday is none
    expect(businessDaysBetween("2026-11-20", "2026-11-23")).toBe(1);
    expect(businessDaysBetween("2026-11-21", "2026-11-22")).toBe(0);
    expect(businessDaysBetween("2026-11-26", "2026-11-19")).toBe(0);
  });
  it("tells whether a scoping call is within the target after a held session", () => {
    expect(withinBusinessDays("2026-11-19", "2026-11-26", 5)).toBe(true);
    expect(withinBusinessDays("2026-11-19", "2026-11-27", 5)).toBe(false);
    expect(withinBusinessDays("2026-11-19", "2026-11-18", 5)).toBe(false);
    expect(withinBusinessDays("2026-11-19", "2026-11-19", 5)).toBe(true);
  });
  it("is identical on repeat", () => {
    expect(businessDaysBetween("2026-01-01", "2026-03-31")).toBe(
      businessDaysBetween("2026-01-01", "2026-03-31"),
    );
  });
});
