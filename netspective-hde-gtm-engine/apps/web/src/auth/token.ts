import { headers } from "next/headers.js";
import { getToken } from "next-auth/jwt";
import { evaluateSession, loadSessionPolicy } from "./session-policy.js";

const policy = loadSessionPolicy();

// Reads the ID token from the encrypted session cookie on the server. It is deliberately not part of
// the session object returned to browsers. An idle or past-lifetime session yields no token, so a guard sends
// the person to sign in on that very request (feature 013, T070); the proxy extends an active session.
export async function serverIdToken(): Promise<string | undefined> {
  const token = await getToken({
    req: { headers: await headers() } as never,
    secret: process.env["AUTH_SECRET"] ?? "",
    secureCookie: process.env["NODE_ENV"] === "production",
  });
  if (!token?.idToken) return undefined;
  const state =
    token.issuedAt !== undefined && token.lastActivityAt !== undefined
      ? { idToken: token.idToken, issuedAt: token.issuedAt, lastActivityAt: token.lastActivityAt }
      : null;
  return evaluateSession(state, Date.now(), policy) === "valid" ? token.idToken : undefined;
}
