import { beforeEach, describe, expect, it, vi } from "vitest";

const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
vi.mock("next/navigation.js", () => ({ redirect: (u: string) => redirect(u) }));
let pathname: string | null = null;
vi.mock("next/headers.js", () => ({
  headers: async () => ({ get: (k: string) => (k === "x-pathname" ? pathname : null) }),
}));
const serverIdToken = vi.fn();
vi.mock("../src/auth/token.js", () => ({ serverIdToken: () => serverIdToken() }));
const fetchCurrentUser = vi.fn();
vi.mock("../src/lib/server-api.js", () => ({
  fetchCurrentUser: (t: string) => fetchCurrentUser(t),
}));

import { requirePermission } from "../src/lib/authz.js";

const principal = (permissions: string[]) => ({
  id: "u1",
  email: "a@example.test",
  status: "active",
  roles: [],
  permissions,
});

beforeEach(() => {
  redirect.mockClear();
  serverIdToken.mockReset();
  fetchCurrentUser.mockReset();
});

describe("requirePermission return path", () => {
  it("sends a signed-out person to sign-in carrying the requested path", async () => {
    pathname = "/signals?status=proposed";
    serverIdToken.mockResolvedValue(undefined);
    await expect(requirePermission("signals.read")).rejects.toThrow(
      "NEXT_REDIRECT:/api/auth/signin?callbackUrl=%2Fsignals%3Fstatus%3Dproposed",
    );
    pathname = null;
  });
  it("drops an unsafe path", async () => {
    pathname = "//evil.example";
    serverIdToken.mockResolvedValue(undefined);
    await expect(requirePermission("signals.read")).rejects.toThrow(
      "NEXT_REDIRECT:/api/auth/signin",
    );
    pathname = null;
  });
});

describe("requirePermission", () => {
  it("redirects to sign-in without a token", async () => {
    serverIdToken.mockResolvedValue(undefined);
    await expect(requirePermission("signals.read")).rejects.toThrow(
      "NEXT_REDIRECT:/api/auth/signin",
    );
    expect(fetchCurrentUser).not.toHaveBeenCalled();
  });

  it("redirects to sign-in when the API says unauthenticated", async () => {
    serverIdToken.mockResolvedValue("t");
    fetchCurrentUser.mockResolvedValue("unauthenticated");
    await expect(requirePermission("signals.read")).rejects.toThrow(
      "NEXT_REDIRECT:/api/auth/signin",
    );
  });

  it("returns a forbidden marker, never the principal, when the API says forbidden", async () => {
    serverIdToken.mockResolvedValue("t");
    fetchCurrentUser.mockResolvedValue("forbidden");
    expect(await requirePermission("signals.read")).toEqual({ forbidden: true });
  });

  it("returns forbidden when the right is missing", async () => {
    serverIdToken.mockResolvedValue("t");
    fetchCurrentUser.mockResolvedValue(principal(["offers.read"]));
    expect(await requirePermission("signals.read")).toEqual({ forbidden: true });
  });

  it("returns the principal when the right is held", async () => {
    serverIdToken.mockResolvedValue("t");
    const p = principal(["signals.read", "signals.review"]);
    fetchCurrentUser.mockResolvedValue(p);
    expect(await requirePermission("signals.read")).toEqual({
      forbidden: false,
      principal: p,
      can: expect.any(Function),
    });
  });

  it("with a list, any one right is enough", async () => {
    serverIdToken.mockResolvedValue("t");
    fetchCurrentUser.mockResolvedValue(principal(["claims.read"]));
    const r = await requirePermission(["offers.read", "claims.read"]);
    expect(r.forbidden).toBe(false);
  });

  it("exposes can() so a page decides which edit controls to render", async () => {
    serverIdToken.mockResolvedValue("t");
    fetchCurrentUser.mockResolvedValue(principal(["signals.read", "signals.review"]));
    const r = await requirePermission("signals.read");
    if (r.forbidden) throw new Error("unexpected");
    expect(r.can("signals.review")).toBe(true);
    expect(r.can("signals.record")).toBe(false);
  });

  it("fetches the principal once per call", async () => {
    serverIdToken.mockResolvedValue("t");
    fetchCurrentUser.mockResolvedValue(principal(["signals.read"]));
    await requirePermission("signals.read");
    expect(fetchCurrentUser).toHaveBeenCalledTimes(1);
  });
});
