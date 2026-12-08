import { NextResponse, type NextRequest } from "next/server.js";
import { handlers } from "../../../../auth/auth.js";
import { safeReturnPath } from "../../../../lib/return-to.js";

// Auth.js sign-in, callback and sign-out endpoints (feature 013, T068 and T070): the sign-in page that a guard
// redirects to must exist. A `callbackUrl` that is not a safe path on this site is replaced by `/` before the page
// is shown, so a crafted link cannot carry a person to another site after sign-in.
export function GET(request: NextRequest) {
  const url = request.nextUrl;
  const callback = url.searchParams.get("callbackUrl");
  if (
    url.pathname.endsWith("/signin") &&
    callback !== null &&
    safeReturnPath(callback) !== callback
  ) {
    const safe = url.clone();
    safe.searchParams.set("callbackUrl", "/");
    return NextResponse.redirect(safe);
  }
  return handlers.GET(request);
}
export const { POST } = handlers;
