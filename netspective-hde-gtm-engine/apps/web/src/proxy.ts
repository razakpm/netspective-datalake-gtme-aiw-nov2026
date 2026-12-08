import { NextResponse } from "next/server.js";
import { auth } from "./auth/auth.js";

// Runs on every page request (feature 013, T068 and T070). It passes the requested path to server components, so a
// guard can send a signed-out person back to where they were, and it keeps the session honest: Auth.js re-reads
// the cookie here, so an idle or expired session is ended (its cookie dropped) and an active one is extended.
// Next.js 16 calls this file `proxy`; it was `middleware`.
export const proxy = auth((incoming) => {
  const request = incoming as unknown as Request;
  const headers = new Headers(request.headers);
  const here = new URL(request.url);
  headers.set("x-pathname", here.pathname + here.search);
  return NextResponse.next({ request: { headers } });
});

export const config = { matcher: ["/((?!_next/|api/|favicon.ico).*)"] };
