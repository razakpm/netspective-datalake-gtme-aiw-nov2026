import http from "node:http";
import net from "node:net";
import { describe, expect, it } from "vitest";
import { CANARY_PHI, CANARY_SECRET } from "../../packages/domain/test-support/canaries.js";
import { isLoopback, TestNetworkError } from "./no-network.js";

// Tasks T131 and T132: the guards installed by vitest.config.ts are active in this project.
const tap = () =>
  (globalThis as Record<symbol, ((line: string) => void) | undefined>)[Symbol.for("gtm.logTap")];

describe("no real network (T132)", () => {
  it("refuses fetch, http and net to anything but this machine", async () => {
    await expect(fetch("https://example.org/")).rejects.toBeInstanceOf(TestNetworkError);
    expect(() => http.get("http://example.org/")).toThrow(TestNetworkError);
    expect(() => net.connect(443, "example.org")).toThrow(TestNetworkError);
  });
  it("allows loopback, which the in-process fakes use", () => {
    for (const host of ["localhost", "127.0.0.1", "::1", "[::1]", undefined])
      expect(isLoopback(host)).toBe(true);
    for (const host of ["example.org", "10.0.0.1", "169.254.169.254"])
      expect(isLoopback(host)).toBe(false);
  });
});

describe("log scan (T131)", () => {
  it("watches the application logger", () => {
    expect(typeof tap()).toBe("function");
  });
  it.fails("fails a test whose logger output carries the secret canary", () => {
    tap()!(`{"msg":"x","token":"${CANARY_SECRET}"}`);
  });
  it.fails("fails a test whose logger output carries the PHI canary", () => {
    tap()!(`{"msg":"${CANARY_PHI}"}`);
  });
  it("passes when the output is clean", () => {
    tap()!('{"msg":"nothing sensitive","token":"[REDACTED]"}');
  });
});
