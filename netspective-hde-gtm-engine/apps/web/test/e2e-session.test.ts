import { describe, expect, it } from "vitest";
import { decode } from "next-auth/jwt";
import { AUTH_SECRET, SESSION_COOKIE, mintSessionCookie } from "../e2e/support/session.js";

describe("e2e session cookie", () => {
  it("decodes to the token the app reads", async () => {
    const value = await mintSessionCookie("id-token-1", { issuedAt: 1000, lastActivityAt: 2000 });
    const token = await decode({ token: value, secret: AUTH_SECRET, salt: SESSION_COOKIE });
    expect(token).toMatchObject({ idToken: "id-token-1", issuedAt: 1000, lastActivityAt: 2000 });
  });
  it("is not readable with another secret", async () => {
    const value = await mintSessionCookie("id-token-1");
    await expect(decode({ token: value, secret: "other", salt: SESSION_COOKIE })).rejects.toThrow();
  });
});
