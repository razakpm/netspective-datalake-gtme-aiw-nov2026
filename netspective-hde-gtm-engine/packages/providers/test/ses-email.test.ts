import { describe, expect, it } from "vitest";
import { emailErrorClass, SesEmail, sigV4Sign, type EmailRequest } from "../src/index.js";

// Feature 009 task T064 (research R-13): the hand-signed SES v2 adapter over a recorded fake fetch.
// No real endpoint is called. The signing vector is AWS's published "get-vanilla" example (documentation
// example credentials, not real ones).
const SECRET = "s".repeat(40);
const request = (over: Partial<EmailRequest> = {}): EmailRequest => ({
  from: { name: "Netspective", address: "team@mail.example.org" },
  replyTo: "replies@example.org",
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
type Call = { url: string; init: RequestInit };
function fakeFetch(respond: (c: Call) => Response | Promise<Response> | Error) {
  const calls: Call[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    const c = { url, init };
    calls.push(c);
    const r = await respond(c);
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ses = (fetch: typeof globalThis.fetch) =>
  new SesEmail({
    region: "us-east-1",
    accessKeyId: "AKIDEXAMPLE0000000000",
    secretAccessKey: SECRET,
    fetch,
    now: () => new Date("2026-12-03T10:00:00.000Z"),
  });

describe("sigV4Sign", () => {
  it("matches the published get-vanilla vector", () => {
    const h = sigV4Sign({
      method: "GET",
      url: "https://example.amazonaws.com/",
      headers: {},
      body: "",
      region: "us-east-1",
      service: "service",
      accessKeyId: "AKIDEXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
      now: new Date("2015-08-30T12:36:00Z"),
    });
    expect(h["Authorization"]).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31",
    );
    expect(h["x-amz-date"]).toBe("20150830T123600Z");
  });
});

describe("SesEmail", () => {
  it("sends SendEmail with both bodies and the unsubscribe headers, signed, and returns the id", async () => {
    const f = fakeFetch(() => json(200, { MessageId: "ses-1" }));
    const r = await ses(f.fetch).send(request());
    expect(r).toEqual({
      ok: true,
      value: {
        providerMessageId: "ses-1",
        acceptedAt: "2026-12-03T10:00:00.000Z",
        messageIdHeader: "<ses-1@us-east-1.amazonses.com>",
      },
      correlationId: null,
    });
    const call = f.calls[0]!;
    expect(call.url).toBe("https://email.us-east-1.amazonaws.com/v2/email/outbound-emails");
    const body = JSON.parse(String(call.init.body));
    expect(body.Content.Simple.Subject.Data).toBe("A practical note on sender onboarding");
    expect(body.Content.Simple.Body.Text.Data).toBe("Hello");
    expect(body.Content.Simple.Body.Html.Data).toBe("<p>Hello</p>");
    expect(body.Content.Simple.Headers).toEqual([
      { Name: "List-Unsubscribe", Value: "<https://app.example.org/api/v1/public/unsubscribe/t>" },
      { Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" },
    ]);
    expect(body.FromEmailAddress).toBe('"Netspective" <team@mail.example.org>');
    const headers = call.init.headers as Record<string, string>;
    expect(headers["Authorization"]).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE0000000000\/20261203\/us-east-1\/ses\/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
    expect(JSON.stringify(call)).not.toContain(SECRET);
  });
  it.each([
    [() => json(429, { __type: "TooManyRequestsException" }), "throttled", "retryable"],
    [() => json(503, {}), "provider_unavailable", "retryable"],
    [
      () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }),
      "connection_refused",
      "retryable",
    ],
    [() => json(400, { __type: "MessageRejected" }), "rejected_address", "permanent"],
    [
      () => json(400, { __type: "MailFromDomainNotVerifiedException" }),
      "identity_unverified",
      "permanent",
    ],
    [() => json(400, { __type: "BadRequestException" }), "invalid_content", "permanent"],
    [() => Object.assign(new Error("aborted"), { name: "AbortError" }), "timeout", "ambiguous"],
    [
      () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } }),
      "connection_reset",
      "ambiguous",
    ],
    [() => json(500, {}), "provider_exception", "ambiguous"],
  ] as const)("maps a failure to its class (%#)", async (respond, code, cls) => {
    const f = fakeFetch(respond as never);
    const r = await ses(f.fetch).send(request());
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe(code);
      expect(emailErrorClass(r.error)).toBe(cls);
      expect(JSON.stringify(r)).not.toContain(SECRET);
    }
  });
  it("refuses a request without the unsubscribe headers before calling SES", async () => {
    const f = fakeFetch(() => json(200, { MessageId: "x" }));
    const r = await ses(f.fetch).send(request({ headers: {} }));
    expect(!r.ok && r.error.code).toBe("missing_unsubscribe_headers");
    expect(f.calls).toHaveLength(0);
  });
  it("maps GetEmailIdentity to verified and DKIM", async () => {
    const f = fakeFetch(() =>
      json(200, { VerifiedForSendingStatus: true, DkimAttributes: { Status: "SUCCESS" } }),
    );
    expect(await ses(f.fetch).checkDomain("mail.example.org")).toEqual({
      ok: true,
      value: { verified: true, dkimVerified: true },
    });
    expect(f.calls[0]!.url).toBe(
      "https://email.us-east-1.amazonaws.com/v2/email/identities/mail.example.org",
    );
    const missing = fakeFetch(() => json(404, { __type: "NotFoundException" }));
    expect(await ses(missing.fetch).checkDomain("mail.example.org")).toEqual({
      ok: true,
      value: { verified: false, dkimVerified: false },
    });
  });
  it("refuses an invalid region at construction", () => {
    expect(
      () => new SesEmail({ region: "nowhere", accessKeyId: "a", secretAccessKey: SECRET }),
    ).toThrow(/region/);
  });
});
