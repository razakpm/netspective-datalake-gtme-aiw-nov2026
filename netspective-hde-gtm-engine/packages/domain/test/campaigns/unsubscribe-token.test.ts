import { describe, expect, it } from "vitest";
import { issueToken, readToken, tokenHash } from "../../src/index.js";

// Feature 009 task T055.
const KEY = "k".repeat(32);
describe("unsubscribe tokens", () => {
  it("round-trips", () => {
    const t = issueToken("cr-0193-abc", KEY);
    expect(readToken(t, KEY)).toBe("cr-0193-abc");
  });
  it("returns null for a changed character, another key or an unknown format", () => {
    const t = issueToken("cr-1", KEY);
    const flipped = t.slice(0, -1) + (t.endsWith("A") ? "B" : "A");
    expect(readToken(flipped, KEY)).toBeNull();
    expect(
      readToken(issueToken("cr-2", KEY).split(".")[0] + "." + t.split(".")[1], KEY),
    ).toBeNull();
    expect(readToken(t, "x".repeat(32))).toBeNull();
    for (const bad of ["", "abc", "a.b.c", "../../etc", `${t}x`])
      expect(readToken(bad, KEY)).toBeNull();
  });
  it("stores a hash, never the token, and tokens do not expire", () => {
    const t = issueToken("cr-1", KEY);
    expect(tokenHash(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash(t)).not.toContain(t);
    expect(issueToken("cr-1", KEY)).toBe(t);
  });
});
