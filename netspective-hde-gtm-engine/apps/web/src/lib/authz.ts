import { serverIdToken } from "../auth/token.js";
import type { Principal } from "./principal.js";
import { redirectToSignIn } from "./sign-in-redirect.js";
import { fetchCurrentUser } from "./server-api.js";

// Server-side page guard (feature 013, FR-006). Hiding a control is a convenience; the API enforces every
// right on every request. A forbidden result carries no data, so a page cannot leak what it never received.

export type Authorised = {
  forbidden: false;
  principal: Principal;
  can: (permission: string) => boolean;
};
export type Forbidden = { forbidden: true };

/** Redirects to sign-in when unauthenticated; returns `{ forbidden: true }` when none of the rights is held. */
export async function requirePermission(
  required: string | readonly string[],
): Promise<Authorised | Forbidden> {
  const idToken = await serverIdToken();
  if (!idToken) return redirectToSignIn();
  const me = await fetchCurrentUser(idToken);
  if (me === "unauthenticated") return redirectToSignIn();
  if (me === "forbidden") return { forbidden: true };
  const held = new Set(me.permissions);
  const needed = typeof required === "string" ? [required] : required;
  if (!needed.some((p) => held.has(p))) return { forbidden: true };
  return { forbidden: false, principal: me, can: (permission) => held.has(permission) };
}
