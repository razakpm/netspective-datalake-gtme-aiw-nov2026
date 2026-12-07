import { describe, expect, it } from "vitest";
import { toCsv } from "../../src/analytics/index.js";

describe("toCsv", () => {
  it("writes a header, rows, CRLF line ends and a trailing newline", () => {
    expect(
      toCsv(
        ["a", "b"],
        [
          [1, "x"],
          [2, null],
        ],
      ),
    ).toBe("a,b\r\n1,x\r\n2,\r\n");
  });
  it("quotes commas, quotes and line breaks", () => {
    expect(toCsv(["t"], [['say "hi", ok'], ["two\nlines"]])).toBe(
      't\r\n"say ""hi"", ok"\r\n"two\nlines"\r\n',
    );
  });
  it("neutralises spreadsheet formulas but leaves numbers alone", () => {
    expect(toCsv(["t"], [["=SUM(A1)"], ["+1"], ["-2"], ["@x"], [-5]])).toBe(
      "t\r\n'=SUM(A1)\r\n'+1\r\n'-2\r\n'@x\r\n-5\r\n",
    );
  });
  it("writes an empty table as the header only", () => {
    expect(toCsv(["a"], [])).toBe("a\r\n");
  });
});
