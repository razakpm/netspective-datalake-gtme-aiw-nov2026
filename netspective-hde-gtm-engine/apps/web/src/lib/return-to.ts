// Where to send a person back to after signing in (feature 013, T068). Only a same-origin path is kept: a value
// that is absolute, protocol-relative, contains `..` or a backslash, or is not a path is replaced by `/`.
export function safeReturnPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/")) return "/";
  if (raw.startsWith("//") || raw.includes("\\") || raw.includes("..")) return "/";
  for (const ch of raw) if (ch.charCodeAt(0) < 32) return "/";
  return raw;
}

export function signInUrl(path: string | null | undefined): string {
  const back = safeReturnPath(path);
  return back === "/"
    ? "/api/auth/signin"
    : `/api/auth/signin?callbackUrl=${encodeURIComponent(back)}`;
}
