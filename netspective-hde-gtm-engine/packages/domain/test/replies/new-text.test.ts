import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { newText, readMime } from "../../src/index.js";

// Feature 010 task T028 (research R-07).
const body = (name: string) =>
  readMime(
    readFileSync(
      join(import.meta.dirname, "../../../../tests/fixtures/replies/mime", `${name}.eml`),
      "utf8",
    ),
  ).text;

describe("newText", () => {
  it("drops the quoted thread after 'On … wrote:' and quoted lines", () => {
    const t = newText(body("plain-interested"));
    expect(t).toContain("Could we book a session next month?");
    expect(t).not.toContain("Unsubscribe");
    expect(t).not.toContain("wrote:");
  });
  it("drops quoted footers, Outlook blocks and signatures", () => {
    expect(newText(body("quotes-footer"))).toBe("Thanks for the note.");
    expect(newText(body("outlook-quote"))).toBe(
      "Wrong person, please talk to Jordan Exec, our CIO.",
    );
    expect(newText(body("signature"))).toBe("Happy to talk next week.");
    expect(newText("-----Original Message-----\nold")).toBe("");
    expect(newText("> only quoted\n> lines")).toBe("");
  });
});
