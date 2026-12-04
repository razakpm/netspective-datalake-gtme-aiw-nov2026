import { describe, expect, it } from "vitest";
import { MailpitEmail, type EmailRequest } from "../src/index.js";

// Feature 009 task T064: the development Mailpit adapter.
const request: EmailRequest = {
  from: { name: "Netspective", address: "team@mail.example.org" },
  replyTo: "replies@example.org",
  to: "alex.interop@northvale-hie.example",
  subject: "A practical note",
  html: "<p>Hello</p>",
  text: "Hello",
  headers: {
    "List-Unsubscribe": "<https://x.example/u>",
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  },
  tags: { message_id: "m1" },
};
describe("MailpitEmail", () => {
  it("posts to the send API", async () => {
    const calls: { url: string; body: string }[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body) });
      return new Response(JSON.stringify({ ID: "mp-1" }), { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    const m = new MailpitEmail({
      url: "http://localhost:8025/",
      production: false,
      fetch,
      now: () => new Date("2026-12-03T00:00:00Z"),
    });
    expect(await m.send(request)).toMatchObject({ ok: true, value: { providerMessageId: "mp-1" } });
    expect(calls[0]!.url).toBe("http://localhost:8025/api/v1/send");
    const body = JSON.parse(calls[0]!.body);
    expect(body).toMatchObject({
      Subject: "A practical note",
      Text: "Hello",
      HTML: "<p>Hello</p>",
      To: [{ Email: request.to }],
    });
    expect(body.Headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(body.Headers["Message-ID"]).toMatch(/^<[0-9a-f-]{36}@mailpit\.local>$/);
    expect(await m.checkDomain()).toEqual({
      ok: true,
      value: { verified: true, dkimVerified: true },
    });
  });
  it("is refused in production", async () => {
    const m = new MailpitEmail({
      url: "http://localhost:8025",
      production: true,
      fetch: (() => {
        throw new Error("no");
      }) as never,
    });
    const r = await m.send(request);
    expect(!r.ok && r.error.code).toBe("send_refused");
  });
});
