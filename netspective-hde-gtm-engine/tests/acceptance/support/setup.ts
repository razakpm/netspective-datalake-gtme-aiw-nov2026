import http from "node:http";
import https from "node:https";
import net from "node:net";
import { afterEach } from "vitest";

// Setup file of the acceptance project (feature 014, FR-023, FR-028, SC-006). Any real network call fails
// with a named error. The in-process API (`app.inject`) needs no network, so nothing legitimate is blocked.

export class AcceptanceNetworkError extends Error {
  constructor(target: string) {
    super(`acceptance suite: real network call to ${target} is not allowed (synthetic fakes only)`);
    this.name = "AcceptanceNetworkError";
  }
}

const target = (arg: unknown): string => {
  if (typeof arg === "string") return arg;
  if (arg instanceof URL) return arg.host;
  if (arg && typeof arg === "object") {
    const o = arg as { host?: string; hostname?: string; port?: number | string };
    return `${o.hostname ?? o.host ?? "unknown"}${o.port ? `:${o.port}` : ""}`;
  }
  return "unknown";
};

const blocked = (name: string) =>
  function blockedCall(...args: unknown[]): never {
    void name;
    throw new AcceptanceNetworkError(target(args[0]));
  };

globalThis.fetch = (async (input: unknown) => {
  const url =
    typeof input === "object" && input !== null && "url" in input ? (input as Request).url : input;
  throw new AcceptanceNetworkError(target(url));
}) as typeof fetch;
(http as { request: unknown }).request = blocked("http.request");
(http as { get: unknown }).get = blocked("http.get");
(https as { request: unknown }).request = blocked("https.request");
(https as { get: unknown }).get = blocked("https.get");
(net as { connect: unknown }).connect = blocked("net.connect");
(net as { createConnection: unknown }).createConnection = blocked("net.createConnection");

/** What a scenario's end-of-run checks need from the composed fixture (a structural subset). */
export interface SendAudit {
  email: { sent: readonly unknown[]; requests: readonly unknown[] };
  fakeLlm: { calls: readonly { instructions: string; dataBlocks: readonly { text: string }[] }[] };
}

/** Nothing was sent: the fake email provider accepted no request (FR-028). */
export function expectNothingSent(fx: Pick<SendAudit, "email">): void {
  if (fx.email.sent.length > 0 || fx.email.requests.length > 0) {
    throw new Error(
      `acceptance suite: ${fx.email.requests.length} message request(s) reached the email provider; expected none`,
    );
  }
}

/** The fake model received no content that a caller-supplied detector flags (prohibited-content check). */
export function expectNoProhibitedToModel(
  fx: Pick<SendAudit, "fakeLlm">,
  detect: (text: string) => boolean,
): void {
  for (const call of fx.fakeLlm.calls) {
    const text = [call.instructions, ...call.dataBlocks.map((b) => b.text)].join("\n");
    if (detect(text)) {
      throw new Error("acceptance suite: content flagged by the PHI guard reached the model");
    }
  }
}

afterEach(() => {
  // Per-test cleanup hook reserved for the suite; scenarios register their own end checks.
});
