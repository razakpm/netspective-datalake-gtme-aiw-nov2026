import { createSign, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  hmacSignature,
  snsCanonicalString,
  snsPrecheck,
  snsSignatureValid,
  SnsEnvelopeSchema,
  verifyHmac,
  withinWindow,
  type SnsEnvelope,
} from "../../src/index.js";

// Feature 010 task T019 (research R-03).
const now = new Date("2026-12-03T10:00:00.000Z");
const ts = String(Math.floor(now.getTime() / 1000));
const SECRET = "s".repeat(40);
const OLD = "o".repeat(40);

describe("the timestamp window", () => {
  it("accepts inside, refuses stale and future at the boundary", () => {
    expect(withinWindow("2026-12-03T09:55:00.000Z", now, 300)).toBe("ok");
    expect(withinWindow("2026-12-03T09:54:59.000Z", now, 300)).toBe("stale");
    expect(withinWindow("2026-12-03T10:05:01.000Z", now, 300)).toBe("future");
    expect(withinWindow("not a date", now, 300)).toBe("invalid");
  });
});

describe("HMAC verification", () => {
  const base = { body: '{"a":1}', timestamp: ts, secret: SECRET, now, windowSeconds: 300 };
  it("passes a correct signature and fails a changed byte, a wrong secret or a missing header", () => {
    const signature = hmacSignature(SECRET, ts, '{"a":1}');
    expect(verifyHmac({ ...base, signature })).toEqual({ ok: true, usedPrevious: false });
    expect(verifyHmac({ ...base, body: '{"a":2}', signature })).toEqual({
      ok: false,
      code: "signature_invalid",
    });
    expect(
      verifyHmac({ ...base, signature: hmacSignature("x".repeat(40), ts, '{"a":1}') }),
    ).toMatchObject({ ok: false });
    expect(verifyHmac({ ...base, signature: undefined })).toEqual({
      ok: false,
      code: "signature_missing",
    });
    expect(verifyHmac({ ...base, timestamp: undefined, signature })).toEqual({
      ok: false,
      code: "signature_missing",
    });
  });
  it("refuses a stale or future timestamp", () => {
    const old = String(Number(ts) - 301);
    expect(
      verifyHmac({ ...base, timestamp: old, signature: hmacSignature(SECRET, old, '{"a":1}') }),
    ).toEqual({
      ok: false,
      code: "timestamp_outside_window",
    });
    const future = String(Number(ts) + 301);
    expect(
      verifyHmac({
        ...base,
        timestamp: future,
        signature: hmacSignature(SECRET, future, '{"a":1}'),
      }).ok,
    ).toBe(false);
  });
  it("accepts the previous secret only before its deadline", () => {
    const signature = hmacSignature(OLD, ts, '{"a":1}');
    expect(
      verifyHmac({
        ...base,
        signature,
        previousSecret: OLD,
        previousUntil: "2026-12-04T00:00:00.000Z",
      }),
    ).toEqual({
      ok: true,
      usedPrevious: true,
    });
    expect(
      verifyHmac({
        ...base,
        signature,
        previousSecret: OLD,
        previousUntil: "2026-12-03T09:00:00.000Z",
      }).ok,
    ).toBe(false);
  });
});

describe("SNS verification", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const TOPIC = "arn:aws:sns:us-east-1:000000000000:ses-events";
  const sign = (m: Omit<SnsEnvelope, "Signature">): SnsEnvelope => {
    const unsigned = { ...m, Signature: "x" } as SnsEnvelope;
    const s = createSign("RSA-SHA256");
    s.update(snsCanonicalString(unsigned), "utf8");
    return { ...unsigned, Signature: s.sign(privateKey, "base64") };
  };
  const notification = (over: Partial<SnsEnvelope> = {}) =>
    sign({
      Type: "Notification",
      MessageId: "m-1",
      TopicArn: TOPIC,
      Message: '{"eventType":"Delivery"}',
      Timestamp: "2026-12-03T09:59:00.000Z",
      SignatureVersion: "2",
      SigningCertURL: "https://sns.us-east-1.amazonaws.com/SimpleNotificationService-test.pem",
      ...over,
    } as SnsEnvelope);

  it("builds the documented canonical strings", () => {
    const n = notification();
    expect(snsCanonicalString(n)).toBe(
      `Message\n{"eventType":"Delivery"}\nMessageId\nm-1\nTimestamp\n2026-12-03T09:59:00.000Z\nTopicArn\n${TOPIC}\nType\nNotification\n`,
    );
    expect(snsCanonicalString({ ...n, Subject: "s" })).toContain(
      "MessageId\nm-1\nSubject\ns\nTimestamp",
    );
    const sub = {
      ...n,
      Type: "SubscriptionConfirmation" as const,
      SubscribeURL: "https://u",
      Token: "t",
    };
    expect(snsCanonicalString(sub)).toBe(
      `Message\n{"eventType":"Delivery"}\nMessageId\nm-1\nSubscribeURL\nhttps://u\nTimestamp\n2026-12-03T09:59:00.000Z\nToken\nt\nTopicArn\n${TOPIC}\nType\nSubscriptionConfirmation\n`,
    );
  });
  it("verifies a signed message and refuses altered text", () => {
    const n = notification();
    expect(SnsEnvelopeSchema.safeParse(n).success).toBe(true);
    expect(snsSignatureValid(n, pem)).toBe(true);
    expect(snsSignatureValid({ ...n, Message: '{"eventType":"Complaint"}' }, pem)).toBe(false);
    expect(snsSignatureValid(n, "not a pem")).toBe(false);
  });
  it("refuses SignatureVersion 1, an unknown topic and a stale timestamp before any certificate is needed", () => {
    const n = notification();
    expect(snsPrecheck(n, [TOPIC], now, 3600)).toEqual({ ok: true });
    expect(snsPrecheck({ ...n, SignatureVersion: "1" }, [TOPIC], now, 3600)).toEqual({
      ok: false,
      code: "signature_version_refused",
    });
    expect(snsPrecheck(n, [], now, 3600)).toEqual({ ok: false, code: "topic_not_allowed" });
    expect(
      snsPrecheck({ ...n, Timestamp: "2026-12-03T08:00:00.000Z" }, [TOPIC], now, 3600),
    ).toEqual({
      ok: false,
      code: "timestamp_outside_window",
    });
  });
});
