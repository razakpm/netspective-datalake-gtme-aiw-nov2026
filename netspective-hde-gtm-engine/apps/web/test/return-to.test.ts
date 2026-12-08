import { describe, expect, it } from "vitest";
import { safeReturnPath, signInUrl } from "../src/lib/return-to.js";

describe("safeReturnPath", () => {
  it("keeps a same-origin path with its query", () => {
    expect(safeReturnPath("/signals?status=proposed")).toBe("/signals?status=proposed");
  });
  it.each([
    "https://evil.example/x",
    "//evil.example/x",
    "/\\evil.example",
    "/a/../b",
    "signals",
    "",
    "/a\nb",
  ])("replaces %j with /", (v) => expect(safeReturnPath(v)).toBe("/"));
  it("replaces nothing and null with /", () => {
    expect(safeReturnPath(null)).toBe("/");
    expect(safeReturnPath(undefined)).toBe("/");
  });
});

describe("signInUrl", () => {
  it("carries the path as callbackUrl", () => {
    expect(signInUrl("/signals?x=1")).toBe("/api/auth/signin?callbackUrl=%2Fsignals%3Fx%3D1");
  });
  it("is plain sign-in for the home page or an unsafe value", () => {
    expect(signInUrl("/")).toBe("/api/auth/signin");
    expect(signInUrl("//evil.example")).toBe("/api/auth/signin");
  });
});
