import { describe, expect, it } from "vitest";
import {
  addBusinessDays,
  businessDaysBetween,
  dueOn,
  scopingStatus,
} from "../../src/qualification/scoping.js";

// Task T059 (spec FR-027, SC-008). 2026-12-07 is a Monday.
describe("business days", () => {
  it("a Monday session plus five is the following Monday", () => {
    expect(addBusinessDays("2026-12-07", 5)).toBe("2026-12-14");
  });
  it("a Friday session plus five is the following Friday", () => {
    expect(addBusinessDays("2026-12-04", 5)).toBe("2026-12-11");
  });
  it("a weekend session counts from the next business day", () => {
    expect(dueOn("2026-12-05", 5)).toBe("2026-12-14");
    expect(dueOn("2026-12-06", 5)).toBe("2026-12-14");
  });
  it("counts business days between two dates, never negative", () => {
    expect(businessDaysBetween("2026-12-07", "2026-12-14")).toBe(5);
    expect(businessDaysBetween("2026-12-11", "2026-12-14")).toBe(1);
    expect(businessDaysBetween("2026-12-14", "2026-12-14")).toBe(0);
    expect(businessDaysBetween("2026-12-14", "2026-12-07")).toBe(0);
  });
  it("takes the target as a parameter", () => {
    expect(dueOn("2026-12-07", 3)).toBe("2026-12-10");
  });
});

describe("scopingStatus", () => {
  const base = { sessionDate: "2026-12-07", targetDays: 5, approachingDays: 2, cleared: false };
  it("is due on the following Monday and not yet overdue", () => {
    expect(scopingStatus({ ...base, today: "2026-12-14" })).toEqual({
      dueOn: "2026-12-14",
      overdueBusinessDays: 0,
      approaching: true,
    });
  });
  it("is one business day overdue on the Tuesday", () => {
    expect(scopingStatus({ ...base, today: "2026-12-15" })).toMatchObject({
      overdueBusinessDays: 1,
      approaching: false,
    });
  });
  it("counts the weekend as no days overdue", () => {
    expect(scopingStatus({ ...base, today: "2026-12-19" })).toMatchObject({
      overdueBusinessDays: 4,
    });
    expect(scopingStatus({ ...base, today: "2026-12-12" })).toMatchObject({
      overdueBusinessDays: 0,
      approaching: true,
    });
  });
  it("flags approaching only inside the window", () => {
    expect(scopingStatus({ ...base, today: "2026-12-07" })?.approaching).toBe(false);
    expect(scopingStatus({ ...base, today: "2026-12-10" })?.approaching).toBe(true);
    expect(scopingStatus({ ...base, today: "2026-12-10", approachingDays: 0 })?.approaching).toBe(
      false,
    );
  });
  it("is gone once cleared", () => {
    expect(scopingStatus({ ...base, today: "2026-12-15", cleared: true })).toBeNull();
  });
});
