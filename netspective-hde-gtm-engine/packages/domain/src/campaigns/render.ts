import { createHash } from "node:crypto";
import type { Parts, Statement } from "../content/statements.js";

// Deterministic message rendering (feature 009, research R-11): subject, HTML and plain text from the
// content version, the recipient's personal lines and a fixed footer (sender organisation, postal address,
// the visible unsubscribe link, why they received it). Everything is HTML-escaped; there are no remote
// images or tracking pixels. The same inputs always give the same output and hash.

export interface SenderIdentityFacts {
  fromName: string;
  sendingSubdomain: string;
  replyTo: string;
  postalAddress: string;
}

export interface RenderInput {
  subject: string;
  parts: Parts;
  /** The recipient's personal lines (persona and account statements chosen for them). */
  personal: readonly Statement[];
  identity: SenderIdentityFacts;
  /** The visible link: {PUBLIC_BASE_URL}/public/unsubscribe/{token}. */
  unsubscribeUrl: string;
  /** The one-click target: {PUBLIC_BASE_URL}/api/v1/public/unsubscribe/{token}. */
  oneClickUrl: string;
  /** One line saying why they received it. */
  reason: string;
}

export interface RenderedMessage {
  subject: string;
  html: string;
  text: string;
  from: { name: string; address: string };
  replyTo: string;
  headers: Record<string, string>;
  textHash: string;
}

export const escapeHtml = (s: string): string =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const fromAddress = (identity: SenderIdentityFacts): string =>
  `team@${identity.sendingSubdomain}`;

export function renderMessage(input: RenderInput): RenderedMessage {
  const body: Statement[] = [...input.personal, ...input.parts.core];
  const footerText = [
    `${input.identity.fromName}, ${input.identity.postalAddress}`,
    `You received this because ${input.reason}`,
    `Unsubscribe: ${input.unsubscribeUrl}`,
  ];
  const text = [...body.map((s) => s.text), "--", ...footerText].join("\n\n");
  const html = [
    "<!doctype html><html><body>",
    ...body.map((s) => `<p>${escapeHtml(s.text)}</p>`),
    "<hr>",
    `<p>${escapeHtml(input.identity.fromName)}, ${escapeHtml(input.identity.postalAddress)}</p>`,
    `<p>You received this because ${escapeHtml(input.reason)}</p>`,
    `<p><a href="${escapeHtml(input.unsubscribeUrl)}">Unsubscribe</a></p>`,
    "</body></html>",
  ].join("");
  const headers = {
    "List-Unsubscribe": `<${input.oneClickUrl}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
  const from = { name: input.identity.fromName, address: fromAddress(input.identity) };
  const textHash = createHash("sha256")
    .update(JSON.stringify([input.subject, html, text, headers, from, input.identity.replyTo]))
    .digest("hex");
  return {
    subject: input.subject,
    html,
    text,
    from,
    replyTo: input.identity.replyTo,
    headers,
    textHash,
  };
}
