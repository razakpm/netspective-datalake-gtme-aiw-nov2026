import { headers } from "next/headers.js";
import { redirect } from "next/navigation.js";
import { signInUrl } from "./return-to.js";

/** Sends a signed-out person to sign in, carrying the route they asked for (the proxy sets `x-pathname`). */
export async function redirectToSignIn(): Promise<never> {
  return redirect(signInUrl((await headers()).get("x-pathname")));
}
