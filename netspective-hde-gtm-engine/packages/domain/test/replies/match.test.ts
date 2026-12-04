import { describe, expect, it } from "vitest";
import { matchReply } from "../../src/index.js";

// Feature 010 task T030 (research R-08).
const now = new Date("2026-12-03T10:00:00.000Z");
const lookups = (
  threads: Record<string, string>,
  byAddress: { at: string; id: string } | null,
) => ({
  byThreadRef: (ref: string) => threads[ref] ?? null,
  byAddressSince: (since: Date) =>
    byAddress && Date.parse(byAddress.at) >= since.getTime() ? byAddress.id : null,
});

describe("matchReply", () => {
  it("matches by In-Reply-To or any References id first", () => {
    expect(
      matchReply({ inReplyTo: "<a>", references: [] }, lookups({ "<a>": "m1" }, null), now, 30),
    ).toEqual({ method: "thread", message: "m1" });
    expect(
      matchReply(
        { inReplyTo: "<x>", references: ["<b>", "<a>"] },
        lookups({ "<b>": "m2" }, { at: "2026-12-01T00:00:00Z", id: "m9" }),
        now,
        30,
      ),
    ).toEqual({
      method: "thread",
      message: "m2",
    });
  });
  it("falls back to the sender's address within the window, else unmatched", () => {
    expect(
      matchReply(
        { inReplyTo: null, references: [] },
        lookups({}, { at: "2026-11-10T00:00:00Z", id: "m3" }),
        now,
        30,
      ),
    ).toEqual({
      method: "address",
      message: "m3",
    });
    expect(
      matchReply(
        { inReplyTo: null, references: [] },
        lookups({}, { at: "2026-10-01T00:00:00Z", id: "m3" }),
        now,
        30,
      ),
    ).toEqual({
      method: "none",
      message: null,
    });
  });
});
