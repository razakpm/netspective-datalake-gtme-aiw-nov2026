import { describe, expect, it } from "vitest";
import { namesIn, verifyExtracts } from "../../src/index.js";

// Feature 010 task T035 (research R-11).
const reply =
  "Thanks, this is useful. Our integration lead  Sam Pilot owns the rejection review.\nCould we book a session next month?";

describe("verifyExtracts", () => {
  it("keeps an extract quoted from the new text, whatever the case and spacing", () => {
    const r = verifyExtracts(
      [
        {
          kind: "owner",
          text: "Sam Pilot owns the rejection review",
          quote: "our integration lead Sam   Pilot owns the rejection review",
        },
        { kind: "timing", text: "Next month", quote: "NEXT MONTH" },
      ],
      reply,
    );
    expect(r.kept).toHaveLength(2);
    expect(r.dropped).toBe(0);
  });
  it("drops an extract whose quote is not in the reply", () => {
    const r = verifyExtracts(
      [{ kind: "funding", text: "Funding approved", quote: "our budget is approved" }],
      reply,
    );
    expect(r).toEqual({ kept: [], dropped: 1 });
  });
  it("drops an extract naming a person who is not in its quote", () => {
    const r = verifyExtracts(
      [
        {
          kind: "economic_buyer",
          text: "Pat Example is the economic buyer",
          quote: "Could we book a session next month?",
        },
        {
          kind: "next_step",
          text: "Wants a session next month",
          quote: "Could we book a session next month?",
        },
      ],
      reply,
    );
    expect(r.kept.map((e) => e.kind)).toEqual(["next_step"]);
    expect(r.dropped).toBe(1);
  });
  it("drops an empty quote and finds person-like names", () => {
    expect(verifyExtracts([{ kind: "problem", text: "x", quote: "  " }], reply).dropped).toBe(1);
    expect(namesIn("Talk to Jordan Exec, our CIO, or Sam Pilot")).toEqual([
      "Jordan Exec",
      "Sam Pilot",
    ]);
    expect(namesIn("Next month works")).toEqual(["Next"].slice(1));
  });
});
