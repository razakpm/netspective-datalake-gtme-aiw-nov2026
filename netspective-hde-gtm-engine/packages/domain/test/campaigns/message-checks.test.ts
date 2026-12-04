import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkMessage, renderMessage, type MessageToCheck } from "../../src/index.js";

// Feature 009 task T054 (research R-11) over tests/fixtures/content/message-cases.json.
const cases = (
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, "../../../../tests/fixtures/content/message-cases.json"),
      "utf8",
    ),
  ) as {
    cases: { key: string; part: string; value: string; code: string }[];
  }
).cases;
const identity = {
  fromName: "Netspective",
  sendingSubdomain: "mail.example.org",
  replyTo: "replies@example.org",
  postalAddress: "1 Example Street, Example City",
};
const URL = "https://app.example.org/public/unsubscribe/tok";
const clean = (): MessageToCheck =>
  renderMessage({
    subject: "A practical note on sender onboarding",
    parts: {
      core: [
        { id: "c1", kind: "substantive", text: "Rejection review is where onboarding slows." },
      ],
      persona: [],
      account: [],
    },
    personal: [],
    identity,
    unsubscribeUrl: URL,
    oneClickUrl: "https://app.example.org/api/v1/public/unsubscribe/tok",
    reason: "your organisation works on sender onboarding.",
  });
const codes = (m: MessageToCheck, maxLinks = 5) =>
  checkMessage(m, identity, { maxLinks }, URL).map((f) => f.code);

describe("checkMessage", () => {
  it("passes a clean rendered message", () => {
    expect(codes(clean())).toEqual([]);
  });
  it.each(cases.map((c) => [c.key, c]))("refuses %s", (_k, c) => {
    const m = clean();
    if (c.part === "html") m.html = c.value + m.html;
    else if (c.part === "subject") m.subject = c.value;
    else if (c.part === "from") m.from = { ...m.from, address: c.value };
    else if (c.part === "replyTo") m.replyTo = c.value;
    expect(codes(m)).toContain(c.code);
  });
  it("needs the address and the link in both bodies, and the headers", () => {
    const m = clean();
    expect(codes({ ...m, text: m.text.replace("1 Example Street, Example City", "") })).toEqual([
      "address_missing",
    ]);
    expect(codes({ ...m, html: m.html.replace("1 Example Street, Example City", "") })).toEqual([
      "address_missing",
    ]);
    expect(codes({ ...m, text: m.text.replace(URL, "") })).toEqual(["unsubscribe_link_missing"]);
    expect(codes({ ...m, headers: { "List-Unsubscribe": "<x>" } })).toEqual([
      "unsubscribe_headers_missing",
    ]);
  });
  it("refuses matching foreground and background, randomised wording and too many links", () => {
    const m = clean();
    expect(
      codes({ ...m, html: `<p style="color:#fff;background:#fff">hidden</p>${m.html}` }),
    ).toEqual(["hidden_text"]);
    expect(codes({ ...m, text: `{Hello|Hi} there\n${m.text}` })).toEqual(["randomised_wording"]);
    const links = Array.from(
      { length: 5 },
      (_, i) => `<a href="https://x.example/${i}">more</a>`,
    ).join("");
    expect(codes({ ...m, html: links + m.html })).toEqual(["too_many_links"]);
  });
});

describe("a genuine reply (feature 010 task T013)", () => {
  it("may carry Re: only with the genuineReply option, and never Fwd: or shouting", () => {
    const m = { ...clean(), subject: "Re: A practical note on sender onboarding" };
    expect(codes(m)).toEqual(["subject_deceptive"]);
    expect(checkMessage(m, identity, { maxLinks: 5 }, URL, { genuineReply: true })).toEqual([]);
    expect(
      checkMessage({ ...m, subject: "Fwd: A note" }, identity, { maxLinks: 5 }, URL, {
        genuineReply: true,
      }).map((f) => f.code),
    ).toEqual(["subject_deceptive"]);
    expect(
      checkMessage({ ...m, subject: "RE: SENDER ONBOARDING" }, identity, { maxLinks: 5 }, URL, {
        genuineReply: true,
      }).map((f) => f.code),
    ).toEqual(["subject_deceptive"]);
  });
});
