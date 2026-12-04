import type { SenderIdentityFacts } from "./render.js";

// Rendered-message checks (feature 009, research R-11): honest identity and easy exit. Pure, with codes.

export type MessageFindingCode =
  | "address_missing"
  | "unsubscribe_link_missing"
  | "unsubscribe_headers_missing"
  | "from_domain_mismatch"
  | "reply_to_mismatch"
  | "hidden_text"
  | "link_cloaked"
  | "subject_deceptive"
  | "randomised_wording"
  | "too_many_links";

export interface MessageToCheck {
  subject: string;
  html: string;
  text: string;
  from: { name: string; address: string };
  replyTo: string;
  headers: Record<string, string>;
}

export interface MessageFinding {
  code: MessageFindingCode;
  severity: "blocking";
  statementId: null;
  message: string;
  suggestion: null;
}

const MESSAGES: Record<MessageFindingCode, string> = {
  address_missing: "The postal address must appear in both the HTML and the text.",
  unsubscribe_link_missing: "The unsubscribe link must appear in both the HTML and the text.",
  unsubscribe_headers_missing: "The one-click unsubscribe headers are missing.",
  from_domain_mismatch: "The from address must use the verified sending subdomain.",
  reply_to_mismatch: "The reply-to must be the sender identity's monitored mailbox.",
  hidden_text: "The message hides text.",
  link_cloaked: "A link shows one address and goes to another.",
  subject_deceptive: "The subject fakes a reply or forward, or shouts.",
  randomised_wording: "The message carries randomised wording markers.",
  too_many_links: "The message has too many links.",
};

const ZERO_WIDTH = /[\u200b-\u200f\u2060\ufeff]/;
const HIDDEN_STYLE = [
  /display\s*:\s*none/i,
  /visibility\s*:\s*hidden/i,
  /font-size\s*:\s*0(?![.\d]*[1-9])/i,
  /opacity\s*:\s*0(?![.\d]*[1-9])/i,
];
const COLOURS = /color\s*:\s*([#a-z0-9]+)[^"]*background(?:-color)?\s*:\s*([#a-z0-9]+)/i;
const SPIN = /\{[^{}|]+\|[^{}]+\}|\[\[[^\]]+\]\]|%%[A-Z_]+%%/;

const hostOf = (s: string): string | null => {
  const m = /^(?:https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,})(?:[/:?#]|$)/i.exec(s.trim());
  return m ? m[1]!.toLowerCase() : null;
};
const domainOf = (address: string): string => address.split("@")[1]?.toLowerCase() ?? "";

export function checkMessage(
  m: MessageToCheck,
  identity: SenderIdentityFacts,
  policy: { maxLinks: number },
  unsubscribeUrl: string,
  options: { genuineReply?: boolean } = {},
): MessageFinding[] {
  const codes = new Set<MessageFindingCode>();
  if (
    !m.html.includes(escapeAmp(identity.postalAddress)) &&
    !m.html.includes(identity.postalAddress)
  ) {
    codes.add("address_missing");
  }
  if (!m.text.includes(identity.postalAddress)) codes.add("address_missing");
  if (!m.html.includes(unsubscribeUrl) || !m.text.includes(unsubscribeUrl))
    codes.add("unsubscribe_link_missing");
  const headers = Object.fromEntries(
    Object.entries(m.headers).map(([k, v]) => [k.toLowerCase(), v]),
  );
  if (
    !headers["list-unsubscribe"] ||
    headers["list-unsubscribe-post"] !== "List-Unsubscribe=One-Click"
  ) {
    codes.add("unsubscribe_headers_missing");
  }
  if (domainOf(m.from.address) !== identity.sendingSubdomain.toLowerCase())
    codes.add("from_domain_mismatch");
  if (m.replyTo.toLowerCase() !== identity.replyTo.toLowerCase()) codes.add("reply_to_mismatch");

  if (ZERO_WIDTH.test(m.subject) || ZERO_WIDTH.test(m.html) || ZERO_WIDTH.test(m.text))
    codes.add("hidden_text");
  if (HIDDEN_STYLE.some((p) => p.test(m.html))) codes.add("hidden_text");
  const colours = COLOURS.exec(m.html);
  if (colours && colours[1]!.toLowerCase() === colours[2]!.toLowerCase()) codes.add("hidden_text");

  const anchors = [...m.html.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)];
  for (const [, href, inner] of anchors) {
    const shown = hostOf(inner!.replace(/<[^>]+>/g, ""));
    const target = hostOf(href!);
    if (shown && target && shown !== target) codes.add("link_cloaked");
  }
  if (anchors.length > policy.maxLinks) codes.add("too_many_links");

  const subject = m.subject.trim();
  const letters = subject.replace(/[^A-Za-z]/g, "");
  // A genuine reply to a stored inbound message may carry "Re: " (feature 010); a forward never may.
  const fakeReply = options.genuineReply
    ? /^(fw|fwd)\s*:/i.test(subject)
    : /^(re|fw|fwd)\s*:/i.test(subject);
  if (fakeReply || (letters.length >= 4 && letters === letters.toUpperCase())) {
    codes.add("subject_deceptive");
  }
  if (SPIN.test(m.subject) || SPIN.test(m.text) || SPIN.test(m.html))
    codes.add("randomised_wording");

  return [...codes].map((code) => ({
    code,
    severity: "blocking" as const,
    statementId: null,
    message: MESSAGES[code],
    suggestion: null,
  }));
}

function escapeAmp(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
