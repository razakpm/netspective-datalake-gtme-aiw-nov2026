import { describe, expect, it } from "vitest";
import { PartsSchema, StatementSchema, textHash, type Parts } from "../../src/index.js";

// Feature 009 task T025 (data-model "Typed values").
const parts = (): Parts => ({
  core: [
    { id: "c1", kind: "substantive", text: "Sender onboarding often slows at rejection review." },
    { id: "c2", kind: "fact", text: "A claim.", claimId: "cl1", claimVersionNo: 1 },
    { id: "c3", kind: "cta", text: "Would a session help?" },
  ],
  persona: [
    {
      id: "p1",
      kind: "framing",
      text: "As an integration lead.",
      inputs: [{ kind: "role", ref: "integration_lead" }],
    },
  ],
  account: [],
});

describe("statements", () => {
  it("accepts the shape of data-model.md", () => {
    expect(PartsSchema.safeParse(parts()).success).toBe(true);
  });
  it("limits text to 1 to 600 characters and parts to 20 statements", () => {
    expect(StatementSchema.safeParse({ id: "x", kind: "framing", text: "" }).success).toBe(false);
    expect(
      StatementSchema.safeParse({ id: "x", kind: "framing", text: "a".repeat(601) }).success,
    ).toBe(false);
    expect(
      StatementSchema.safeParse({ id: "x", kind: "framing", text: "a".repeat(600) }).success,
    ).toBe(true);
    const many = Array.from({ length: 21 }, (_, i) => ({
      id: `c${i}`,
      kind: "framing" as const,
      text: "t",
    }));
    expect(PartsSchema.safeParse({ ...parts(), core: many }).success).toBe(false);
  });
  it("needs a claim on a fact and an input on a persona or account statement", () => {
    expect(StatementSchema.safeParse({ id: "x", kind: "fact", text: "t" }).success).toBe(false);
    expect(
      PartsSchema.safeParse({ ...parts(), persona: [{ id: "p1", kind: "framing", text: "t" }] })
        .success,
    ).toBe(false);
    expect(
      PartsSchema.safeParse({ ...parts(), account: [{ id: "a1", kind: "framing", text: "t" }] })
        .success,
    ).toBe(false);
  });
  it("refuses unknown fields, kinds and duplicate ids", () => {
    expect(StatementSchema.safeParse({ id: "x", kind: "claim", text: "t" }).success).toBe(false);
    expect(
      StatementSchema.safeParse({ id: "x", kind: "framing", text: "t", approved: true }).success,
    ).toBe(false);
    const p = parts();
    p.core[1] = { ...p.core[1]!, id: "c1" };
    expect(PartsSchema.safeParse(p).success).toBe(false);
  });
  it("hashes every statement in order and changes with any edit", () => {
    const a = textHash(parts());
    expect(textHash(parts())).toBe(a);
    const edited = parts();
    edited.core[0]!.text = "Sender onboarding often slows at the rejection review.";
    expect(textHash(edited)).not.toBe(a);
    const reordered = parts();
    reordered.core = [reordered.core[1]!, reordered.core[0]!, reordered.core[2]!];
    expect(textHash(reordered)).not.toBe(a);
    const moved = parts();
    moved.account = moved.persona;
    moved.persona = [];
    expect(textHash(moved)).not.toBe(a);
  });
});
