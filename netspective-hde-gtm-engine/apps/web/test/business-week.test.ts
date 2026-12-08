import { describe, expect, it } from "vitest";
import { businessDaysBetween, localDateOf } from "@gtm/domain";
import {
  businessDaysOverdue,
  businessWeek,
  inBusinessWeek,
  localDate,
} from "../src/lib/business-week.js";

const TZ = "America/New_York";

describe("localDate", () => {
  it("agrees with the domain localDateOf", () => {
    for (const iso of [
      "2026-03-08T04:59:59Z",
      "2026-03-08T05:00:00Z",
      "2026-12-07T03:30:00Z",
      "2026-07-01T23:59:00Z",
    ]) {
      expect(localDate(new Date(iso), TZ)).toBe(localDateOf(new Date(iso), TZ));
    }
  });
});

describe("businessWeek", () => {
  it("runs Monday to Sunday around a mid-week day", () => {
    expect(businessWeek(new Date("2026-12-09T15:00:00Z"), TZ)).toEqual({
      start: "2026-12-07",
      end: "2026-12-13",
    });
  });
  it("puts a Saturday in the week that began the previous Monday", () => {
    expect(businessWeek(new Date("2026-12-12T15:00:00Z"), TZ)).toEqual({
      start: "2026-12-07",
      end: "2026-12-13",
    });
  });
  it("uses the business time zone at a week boundary", () => {
    // 2026-12-07 03:30 UTC is still Sunday 2026-12-06 evening in New York.
    expect(businessWeek(new Date("2026-12-07T03:30:00Z"), TZ)).toEqual({
      start: "2026-11-30",
      end: "2026-12-06",
    });
  });
});

describe("inBusinessWeek", () => {
  const now = new Date("2026-12-09T15:00:00Z");
  it("includes the first and last day of the week and excludes the neighbours", () => {
    expect(inBusinessWeek("2026-12-07T14:00:00Z", now, TZ)).toBe(true);
    expect(inBusinessWeek("2026-12-14T04:59:00Z", now, TZ)).toBe(true);
    expect(inBusinessWeek("2026-12-14T05:00:00Z", now, TZ)).toBe(false);
    expect(inBusinessWeek("2026-12-07T04:59:00Z", now, TZ)).toBe(false);
  });
  it("accepts a plain date", () => {
    expect(inBusinessWeek("2026-12-11", now, TZ)).toBe(true);
    expect(inBusinessWeek("2026-12-14", now, TZ)).toBe(false);
  });
});

describe("businessDaysOverdue", () => {
  const pairs: Array<[string, string]> = [
    ["2026-12-07", "2026-12-07"],
    ["2026-12-07", "2026-12-08"],
    ["2026-12-04", "2026-12-07"],
    ["2026-12-05", "2026-12-07"],
    ["2026-12-04", "2026-12-14"],
    ["2026-12-10", "2026-12-08"],
  ];
  it.each(pairs)("matches the domain count from %s to %s", (due, today) => {
    expect(businessDaysOverdue(due, today)).toBe(businessDaysBetween(due, today));
  });
});
