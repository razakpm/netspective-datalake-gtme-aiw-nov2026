import { describe, expect, it } from "vitest";
import { checkMatrix, crossProduct } from "./matrix.js";
import type { MatrixFile } from "./schemas.js";

const owner = { feature: "005", requirement: "FR-010" };
const base = (rows: MatrixFile["rows"]): MatrixFile => ({
  name: "t",
  owner,
  dimensions: { limit: ["none", "3"], usage: ["below", "at"] },
  rows,
});
const row = (limit: string, usage: string) => ({
  values: { limit, usage },
  expect: "x",
  reason: "r",
});
const full = [row("none", "below"), row("none", "at"), row("3", "below"), row("3", "at")];

describe("[014 FR-017] matrix completeness", () => {
  it("lists every combination of the dimensions", () => {
    expect(crossProduct({ a: ["1", "2"], b: ["x", "y", "z"] })).toHaveLength(6);
  });
  it("passes a complete matrix", () => {
    expect(checkMatrix(base(full))).toEqual({ missing: [], duplicated: [], unknown: [] });
  });
  it("reports a missing combination as an incomplete matrix", () => {
    expect(checkMatrix(base(full.slice(1))).missing).toEqual(["limit=none|usage=below"]);
  });
  it("reports a duplicated combination", () => {
    expect(checkMatrix(base([...full, row("3", "at")])).duplicated).toEqual(["limit=3|usage=at"]);
  });
  it("reports a row with an unknown dimension value, or an absent dimension", () => {
    const bad = checkMatrix(
      base([...full, row("9", "at"), { values: { limit: "3" }, expect: "x", reason: "r" }]),
    );
    expect(bad.unknown).toEqual(["limit=9", "usage=<absent>"]);
  });
});
