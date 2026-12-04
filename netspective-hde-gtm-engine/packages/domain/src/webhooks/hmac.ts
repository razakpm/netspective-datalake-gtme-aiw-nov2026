import { createHmac, timingSafeEqual } from "node:crypto";
import { withinWindow, type WindowResult } from "./window.js";

// Shared-secret HMAC verification (feature 001's design, research R-03): HMAC-SHA256 over
// `timestamp + "." + raw body`, sent as `X-Webhook-Signature: sha256=<hex>` with `X-Webhook-Timestamp` (Unix
// seconds) and `X-Webhook-Delivery-Id`. Constant-time comparison; the previous secret is accepted until its
// rotation deadline.

export const hmacSignature = (secret: string, timestamp: string, body: string): string =>
  `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`, "utf8").digest("hex")}`;

const same = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export type HmacResult =
  | { ok: true; usedPrevious: boolean }
  | { ok: false; code: "signature_missing" | "signature_invalid" | "timestamp_outside_window" };

export function verifyHmac(input: {
  body: string;
  timestamp: string | undefined;
  signature: string | undefined;
  secret: string;
  previousSecret?: string | undefined;
  previousUntil?: string | null | undefined;
  now: Date;
  windowSeconds: number;
}): HmacResult {
  if (!input.signature || !input.timestamp || !/^\d{9,12}$/.test(input.timestamp)) {
    return { ok: false, code: "signature_missing" };
  }
  const window: WindowResult = withinWindow(
    Number(input.timestamp),
    input.now,
    input.windowSeconds,
  );
  if (window !== "ok") return { ok: false, code: "timestamp_outside_window" };
  if (same(hmacSignature(input.secret, input.timestamp, input.body), input.signature)) {
    return { ok: true, usedPrevious: false };
  }
  const previousLive =
    input.previousSecret &&
    input.previousUntil &&
    input.now.getTime() < Date.parse(input.previousUntil);
  if (
    previousLive &&
    same(hmacSignature(input.previousSecret!, input.timestamp, input.body), input.signature)
  ) {
    return { ok: true, usedPrevious: true };
  }
  return { ok: false, code: "signature_invalid" };
}
