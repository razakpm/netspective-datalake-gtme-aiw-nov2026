import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// Unsubscribe tokens (feature 009, research R-12): base64url of the campaign recipient id and an
// HMAC-SHA256 under the signing key. Only a hash of the token is stored. Tokens do not expire.

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const mac = (recipientId: string, key: string) =>
  createHmac("sha256", key).update(`unsubscribe:${recipientId}`).digest();

export function issueToken(recipientId: string, key: string): string {
  return `${b64(recipientId)}.${b64(mac(recipientId, key))}`;
}

/** The recipient id, or null for a token that is malformed, altered or signed with another key. */
export function readToken(token: string, key: string): string | null {
  const m = /^([A-Za-z0-9_-]{1,200})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!m) return null;
  const recipientId = Buffer.from(m[1]!, "base64url").toString("utf8");
  if (b64(recipientId) !== m[1]) return null;
  const given = Buffer.from(m[2]!, "base64url");
  const expected = mac(recipientId, key);
  return given.length === expected.length && timingSafeEqual(given, expected) ? recipientId : null;
}

/** What is stored: never the token itself. */
export const tokenHash = (token: string): string =>
  createHash("sha256").update(token).digest("hex");
