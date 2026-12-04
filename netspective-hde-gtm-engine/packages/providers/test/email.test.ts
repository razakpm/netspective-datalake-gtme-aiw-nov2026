import { describe, expect, it } from "vitest";
import { emailErrorClass, FakeEmail, type EmailRequest } from "../src/index.js";

// Feature 009 task T012 (research R-13): the email interface and the fake.
const request = (over: Partial<EmailRequest> = {}): EmailRequest => ({
  from: { name: "Netspective", address: "team@mail.example.org" },
  replyTo: "replies@mail.example.org",
  to: "alex.interop@northvale-hie.example",
  subject: "A practical note on sender onboarding",
  html: "<p>Hello</p>",
  text: "Hello",
  headers: {
    "List-Unsubscribe": "<https://app.example.org/api/v1/public/unsubscribe/t>",
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  },
  tags: { message_id: "m1", campaign_id: "c1" },
  ...over,
});
const clock = () => new Date("2026-12-03T10:00:00Z");

describe("FakeEmail", () => {
  it("accepts a complete request and records it", async () => {
    const email = new FakeEmail(clock);
    const r = await email.send(request());
    expect(r.ok).toBe(true);
    if (r.ok)
      expect(r.value).toEqual({
        providerMessageId: "fake-msg-1",
        acceptedAt: "2026-12-03T10:00:00.000Z",
        messageIdHeader: "<fake-msg-1@fake.example>",
      });
    expect(email.sent).toHaveLength(1);
    expect(email.sent[0]).toMatchObject({
      to: "alex.interop@northvale-hie.example",
      subject: "A practical note on sender onboarding",
    });
  });
  it("refuses a request without both unsubscribe headers or without a text body, permanently", async () => {
    const email = new FakeEmail(clock);
    for (const headers of <Record<string, string>[]>[
      {},
      { "List-Unsubscribe": "<https://x.example>" },
      { "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    ]) {
      const r = await email.send(request({ headers }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(emailErrorClass(r.error)).toBe("permanent");
    }
    const r = await email.send(request({ text: "  " }));
    expect(!r.ok && r.error.code).toBe("missing_text_body");
    expect(email.sent).toHaveLength(0);
  });
  it("keeps tags to identifiers", async () => {
    const email = new FakeEmail(clock);
    const r = await email.send(request({ tags: { to: "alex.interop@northvale-hie.example" } }));
    expect(!r.ok && r.error.code).toBe("invalid_content");
    const r2 = await email.send(request({ tags: { subject: "A practical note" } }));
    expect(!r2.ok && r2.error.code).toBe("invalid_content");
  });
  it("can be scripted to fail in each class, then recovers", async () => {
    const email = new FakeEmail(clock);
    email.failNext("throttled");
    email.failNext("rejected_address");
    email.failNext("timeout");
    const classes = [];
    for (let i = 0; i < 3; i++) {
      const r = await email.send(request());
      if (!r.ok) classes.push([emailErrorClass(r.error), r.error.retryable]);
    }
    expect(classes).toEqual([
      ["retryable", true],
      ["permanent", false],
      ["ambiguous", false],
    ]);
    expect((await email.send(request())).ok).toBe(true);
    email.failWith("provider_unavailable");
    expect((await email.send(request())).ok).toBe(false);
    expect((await email.send(request())).ok).toBe(false);
    email.recover();
    expect((await email.send(request())).ok).toBe(true);
  });
  it("treats an unknown error code as ambiguous", () => {
    expect(emailErrorClass({ code: "something_new", retryable: true })).toBe("ambiguous");
  });
  it("can be slow", async () => {
    const email = new FakeEmail(clock);
    email.slow(20);
    const started = Date.now();
    await email.send(request());
    expect(Date.now() - started).toBeGreaterThanOrEqual(15);
  });
  it("reports domains as scripted, unverified by default", async () => {
    const email = new FakeEmail(clock);
    expect(await email.checkDomain("mail.example.org")).toEqual({
      ok: true,
      value: { verified: false, dkimVerified: false },
    });
    email.setDomain("mail.example.org", { verified: true, dkimVerified: true });
    expect(await email.checkDomain("MAIL.example.org")).toEqual({
      ok: true,
      value: { verified: true, dkimVerified: true },
    });
  });
  it("never lets patient-like content reach the provider", async () => {
    const email = new FakeEmail(clock);
    const r = await email.send(
      request({ text: "Patient DOB 01/02/1960 MRN 1234567 SSN 000-12-3456" }),
    );
    expect(!r.ok && r.error.code).toBe("phi_blocked");
    expect(email.sent).toHaveLength(0);
  });
});
