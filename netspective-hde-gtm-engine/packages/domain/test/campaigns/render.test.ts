import { describe, expect, it } from "vitest";
import { renderMessage, type RenderInput } from "../../src/index.js";

// Feature 009 task T049 (research R-11).
const input = (over: Partial<RenderInput> = {}): RenderInput => ({
  subject: "A practical note on sender onboarding",
  parts: {
    core: [
      { id: "c1", kind: "substantive", text: "Rejection review is where onboarding slows." },
      { id: "c9", kind: "cta", text: "Would a working session help?" },
    ],
    persona: [],
    account: [],
  },
  personal: [
    {
      id: "p1",
      kind: "framing",
      text: "As an integration lead <you> may weigh this & more.",
      inputs: [{ kind: "role", ref: "integration_lead" }],
    },
  ],
  identity: {
    fromName: "Netspective",
    sendingSubdomain: "mail.example.org",
    replyTo: "replies@example.org",
    postalAddress: "1 Example Street, Example City",
  },
  unsubscribeUrl: "https://app.example.org/public/unsubscribe/tok",
  oneClickUrl: "https://app.example.org/api/v1/public/unsubscribe/tok",
  reason: "your organisation works on sender onboarding.",
  ...over,
});

describe("renderMessage", () => {
  it("builds subject, both bodies and the fixed footer", () => {
    const r = renderMessage(input());
    expect(r.subject).toBe("A practical note on sender onboarding");
    for (const body of [r.html, r.text]) {
      expect(body).toContain("Rejection review is where onboarding slows.");
      expect(body).toContain("1 Example Street, Example City");
      expect(body).toContain("https://app.example.org/public/unsubscribe/tok");
      expect(body).toContain("Netspective");
      expect(body).toContain("You received this because");
    }
    expect(r.from).toEqual({ name: "Netspective", address: "team@mail.example.org" });
    expect(r.replyTo).toBe("replies@example.org");
    expect(r.headers).toEqual({
      "List-Unsubscribe": "<https://app.example.org/api/v1/public/unsubscribe/tok>",
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
  });
  it("escapes every text in HTML and adds no image or tracking pixel", () => {
    const r = renderMessage(input());
    expect(r.html).toContain("&lt;you&gt; may weigh this &amp; more.");
    expect(r.html).not.toMatch(/<img|<script|src=/i);
    expect(r.text).toContain("<you>");
  });
  it("gives the same output and hash for the same inputs, and a new hash for any change", () => {
    expect(renderMessage(input())).toEqual(renderMessage(input()));
    expect(renderMessage(input({ subject: "Another subject line" })).textHash).not.toBe(
      renderMessage(input()).textHash,
    );
    expect(renderMessage(input({ personal: [] })).textHash).not.toBe(
      renderMessage(input()).textHash,
    );
  });
});
