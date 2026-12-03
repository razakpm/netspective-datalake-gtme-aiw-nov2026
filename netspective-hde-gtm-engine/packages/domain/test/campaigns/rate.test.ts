import { describe, expect, it } from "vitest";
import { rateAllowance, type AttemptFact } from "../../src/index.js";

// Feature 009 task T062 (research R-15).
const now = new Date("2026-12-03T10:00:00.000Z");
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
const limits = { perSecond: 2, perHour: 5, perDomainPerHour: 2 };
const q = (n: number, domain = "a.example") =>
  Array.from({ length: n }, (_, i) => ({ id: `m${i}`, domain }));

describe("rateAllowance", () => {
  it("starts up to the per-second limit and keeps the rest waiting", () => {
    expect(
      rateAllowance(
        now,
        [],
        limits,
        q(3, "x.example").map((m, i) => ({ ...m, domain: `d${i}.example` })),
      ),
    ).toEqual({
      start: ["m0", "m1"],
      waiting: ["m2"],
    });
  });
  it("counts sent and ambiguous attempts only", () => {
    const attempts: AttemptFact[] = [
      { startedAt: ago(100), outcome: "sent", domain: "z.example" },
      { startedAt: ago(100), outcome: "retryable", domain: "z.example" },
      { startedAt: ago(100), outcome: "permanent", domain: "z.example" },
    ];
    expect(
      rateAllowance(now, attempts, limits, [
        { id: "m0", domain: "b.example" },
        { id: "m1", domain: "c.example" },
      ]).start,
    ).toEqual(["m0"]);
    attempts.push({ startedAt: ago(200), outcome: "ambiguous", domain: "z.example" });
    expect(rateAllowance(now, attempts, limits, q(1)).start).toEqual([]);
  });
  it("respects the hourly and the per-domain limits", () => {
    const hour: AttemptFact[] = Array.from({ length: 5 }, (_, i) => ({
      startedAt: ago(10_000 + i),
      outcome: "sent",
      domain: `d${i}.example`,
    }));
    expect(rateAllowance(now, hour, limits, q(2))).toEqual({ start: [], waiting: ["m0", "m1"] });
    const domain: AttemptFact[] = [
      { startedAt: ago(10_000), outcome: "sent", domain: "a.example" },
    ];
    expect(rateAllowance(now, domain, limits, q(2))).toEqual({ start: ["m0"], waiting: ["m1"] });
    expect(
      rateAllowance(
        now,
        [{ startedAt: ago(3_700_000), outcome: "sent", domain: "a.example" }],
        limits,
        q(1),
      ).start,
    ).toEqual(["m0"]);
  });
  it("takes the limits as parameters", () => {
    expect(
      rateAllowance(now, [], { perSecond: 10, perHour: 10, perDomainPerHour: 10 }, q(4)).start,
    ).toHaveLength(4);
  });
});
