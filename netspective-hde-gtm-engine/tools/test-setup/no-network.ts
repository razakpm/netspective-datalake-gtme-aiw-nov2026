import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";

// No real network in the unit, integration and contract projects (feature 001 task T132, FR-037, SC-010).
// Every outbound call is refused with a named error unless it goes to this machine (loopback), which the
// in-process fakes use (the fake OIDC key server, local test servers). The acceptance project keeps its
// stricter guard (tests/acceptance/support/setup.ts) that refuses loopback too.

export class TestNetworkError extends Error {
  constructor(target: string) {
    super(`tests: real network call to ${target} is not allowed (use a fake provider)`);
    this.name = "TestNetworkError";
  }
}

const LOOPBACK = /^(localhost|127(?:\.\d{1,3}){3}|::1|\[::1\]|0\.0\.0\.0)$/i;

export function isLoopback(host: string | undefined | null): boolean {
  if (host === undefined || host === null || host === "") return true; // Node's default is localhost.
  return LOOPBACK.test(host.replace(/\.$/, ""));
}

function hostOf(arg: unknown): string | undefined {
  if (typeof arg === "string") {
    try {
      return new URL(arg).hostname;
    } catch {
      return arg;
    }
  }
  if (arg instanceof URL) return arg.hostname;
  if (arg && typeof arg === "object") {
    const o = arg as { hostname?: string; host?: string; path?: string; socketPath?: string };
    if (o.socketPath) return "localhost";
    return o.hostname ?? (o.host ? o.host.replace(/:\d+$/, "") : undefined);
  }
  return undefined;
}

/** net.connect(port, host) / net.connect(options) / net.connect(path). */
function netHost(args: unknown[]): string | undefined {
  const [first, second] = args;
  if (typeof first === "number" || (typeof first === "string" && /^\d+$/.test(first)))
    return typeof second === "string" ? second : undefined;
  if (typeof first === "string") return "localhost"; // a local socket path
  return hostOf(first);
}

function guard<F extends (...args: never[]) => unknown>(
  original: F,
  host: (args: unknown[]) => string | undefined,
): F {
  return function guarded(this: unknown, ...args: unknown[]) {
    const target = host(args);
    if (!isLoopback(target)) throw new TestNetworkError(target ?? "unknown");
    return (original as (...a: unknown[]) => unknown).apply(this, args);
  } as F;
}

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: unknown, init?: unknown) => {
  const url =
    typeof input === "object" && input !== null && "url" in input ? (input as Request).url : input;
  const target = hostOf(url);
  if (!isLoopback(target)) throw new TestNetworkError(target ?? "unknown");
  return realFetch(input as Parameters<typeof fetch>[0], init as RequestInit);
}) as typeof fetch;

const first = (args: unknown[]) => hostOf(args[0]);
http.request = guard(http.request, first);
http.get = guard(http.get, first);
https.request = guard(https.request, first);
https.get = guard(https.get, first);
net.connect = guard(net.connect, netHost);
net.createConnection = guard(net.createConnection, netHost);
tls.connect = guard(tls.connect, netHost);
