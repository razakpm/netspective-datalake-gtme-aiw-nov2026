import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext } from "@playwright/test";
import { encode } from "next-auth/jwt";

// Signs a browser context in as one of the synthetic users by minting the Auth.js session cookie directly
// (feature 013, task T019). No test-only sign-in exists in the app: the cookie is the one the app would set
// after a real sign-in, holding the user's ID token, so the proxy and the server pages see a normal session.

export const WEB_ORIGIN = "http://127.0.0.1:3100";
export const AUTH_SECRET = "e2e-secret";
/** Auth.js uses the cookie name as the salt of the encrypted token. */
export const SESSION_COOKIE = "authjs.session-token";

export type E2eUser =
  "operator" | "lead" | "approver" | "executive" | "administrator" | "analyst" | "norole";

export function userToken(user: E2eUser): string {
  const tokens = JSON.parse(
    readFileSync(join(import.meta.dirname, "..", ".runtime", "tokens.json"), "utf8"),
  ) as Record<E2eUser, string>;
  return tokens[user];
}

export interface SessionOptions {
  issuedAt?: number;
  lastActivityAt?: number;
}

/** The encrypted cookie value for an ID token (exported so a unit test can decode it). */
export async function mintSessionCookie(
  idToken: string,
  options: SessionOptions = {},
  secret = AUTH_SECRET,
): Promise<string> {
  const now = Date.now();
  return encode({
    token: {
      sub: "e2e",
      idToken,
      issuedAt: options.issuedAt ?? now,
      lastActivityAt: options.lastActivityAt ?? now,
    },
    secret,
    salt: SESSION_COOKIE,
    maxAge: 8 * 3600,
  });
}

export async function signInAs(
  context: BrowserContext,
  user: E2eUser,
  options: SessionOptions = {},
): Promise<void> {
  const value = await mintSessionCookie(userToken(user), options);
  await context.addCookies([{ name: SESSION_COOKIE, value, url: WEB_ORIGIN }]);
}
