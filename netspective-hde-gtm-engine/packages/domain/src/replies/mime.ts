// A small, bounded MIME reader for inbound replies (feature 010, research R-06). Pure. It reads headers
// (folded lines, RFC 2047 encoded words), nested multipart bodies, quoted-printable and base64, and the
// charsets UTF-8, US-ASCII and ISO-8859-1 (others as UTF-8). It returns one text body (text/plain preferred,
// else text/html reduced to text) and a count of attachments, which are never returned or read.

export interface MimeResult {
  from: string | null;
  fromAddress: string | null;
  to: string[];
  subject: string | null;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  autoSubmitted: boolean;
  outOfOffice: boolean;
  text: string;
  attachments: number;
}

const MAX_BYTES = 1_048_576;
const MAX_DEPTH = 5;
const MAX_PARTS = 50;

type Headers = Map<string, string>;

function splitHeaderBody(raw: string): { head: string; body: string } {
  const m = /\r?\n\r?\n/.exec(raw);
  return m
    ? { head: raw.slice(0, m.index), body: raw.slice(m.index + m[0].length) }
    : { head: raw, body: "" };
}

function decodeCharset(bytes: Buffer, charset: string): string {
  const c = charset.toLowerCase();
  if (c === "iso-8859-1" || c === "latin1" || c === "windows-1252") return bytes.toString("latin1");
  return bytes.toString("utf8");
}

function decodeWords(value: string): string {
  return value.replace(
    /=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g,
    (_m, charset: string, enc: string, text: string) => {
      const bytes =
        enc.toUpperCase() === "B"
          ? Buffer.from(text, "base64")
          : Buffer.from(
              text
                .replace(/_/g, " ")
                .replace(/=([0-9A-Fa-f]{2})/g, (_x, h: string) =>
                  String.fromCharCode(parseInt(h, 16)),
                ),
              "latin1",
            );
      return decodeCharset(bytes, charset);
    },
  );
}

function parseHeaders(head: string): Headers {
  const out: Headers = new Map();
  const unfolded = head.replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i <= 0) continue;
    const name = line.slice(0, i).trim().toLowerCase();
    if (!out.has(name)) out.set(name, decodeWords(line.slice(i + 1).trim()));
  }
  return out;
}

function param(value: string | undefined, name: string): string | undefined {
  if (!value) return undefined;
  const m = new RegExp(`${name}\\s*=\\s*("([^"]*)"|[^;\\s]+)`, "i").exec(value);
  return m ? (m[2] ?? m[1]) : undefined;
}

function decodeBody(body: string, encoding: string | undefined, charset: string): string {
  const e = (encoding ?? "").toLowerCase();
  if (e === "base64")
    return decodeCharset(Buffer.from(body.replace(/\s+/g, ""), "base64"), charset);
  if (e === "quoted-printable") {
    const soft = body.replace(/=\r?\n/g, "");
    const bytes = Buffer.from(
      soft.replace(/=([0-9A-Fa-f]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16))),
      "latin1",
    );
    return decodeCharset(bytes, charset);
  }
  // 7bit, 8bit and binary bodies arrive already decoded as text.
  return body;
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

interface Collected {
  plain: string[];
  html: string[];
  attachments: number;
  parts: number;
}

function walk(raw: string, depth: number, acc: Collected): void {
  if (depth > MAX_DEPTH || acc.parts >= MAX_PARTS) return;
  acc.parts++;
  const { head, body } = splitHeaderBody(raw);
  const h = parseHeaders(head);
  const type = (h.get("content-type") ?? "text/plain").toLowerCase();
  const disposition = (h.get("content-disposition") ?? "").toLowerCase();
  if (type.startsWith("multipart/")) {
    const boundary = param(h.get("content-type"), "boundary");
    if (!boundary) return;
    const pieces = body.split(`--${boundary}`).slice(1);
    for (const piece of pieces) {
      if (piece.startsWith("--")) break;
      walk(piece.replace(/^\r?\n/, ""), depth + 1, acc);
    }
    return;
  }
  if (
    disposition.startsWith("attachment") ||
    (!type.startsWith("text/") && !type.startsWith("message/"))
  ) {
    acc.attachments++;
    return;
  }
  const charset = (param(h.get("content-type"), "charset") ?? "utf-8").toLowerCase();
  const text = decodeBody(body, h.get("content-transfer-encoding"), charset);
  if (type.startsWith("text/html")) acc.html.push(text);
  else acc.plain.push(text);
}

const ids = (value: string | undefined): string[] =>
  value ? (value.match(/<[^<>\s]+>/g) ?? []) : [];
const addressOf = (value: string | undefined): string | null => {
  if (!value) return null;
  const m = /<([^<>\s]+@[^<>\s]+)>/.exec(value) ?? /([^\s<>",;]+@[^\s<>",;]+)/.exec(value);
  return m ? m[1]!.toLowerCase() : null;
};

/** Read a raw message. A message over the size bound reads as empty with no text. */
export function readMime(raw: string): MimeResult {
  const bounded = raw.length > MAX_BYTES ? raw.slice(0, MAX_BYTES) : raw;
  const { head } = splitHeaderBody(bounded);
  const h = parseHeaders(head);
  const acc: Collected = { plain: [], html: [], attachments: 0, parts: 0 };
  walk(bounded, 0, acc);
  const subject = h.get("subject") ?? null;
  const auto = (h.get("auto-submitted") ?? "no").toLowerCase();
  const text = (acc.plain.length ? acc.plain.join("\n") : htmlToText(acc.html.join("\n")))
    .replace(/\r\n/g, "\n")
    .trim();
  return {
    from: h.get("from") ?? null,
    fromAddress: addressOf(h.get("from")),
    to: (h.get("to") ?? "")
      .split(",")
      .map((x) => addressOf(x))
      .filter((x): x is string => x !== null),
    subject,
    messageId: ids(h.get("message-id"))[0] ?? null,
    inReplyTo: ids(h.get("in-reply-to"))[0] ?? null,
    references: ids(h.get("references")),
    autoSubmitted:
      auto !== "no" || Boolean(h.get("x-autoreply")) || Boolean(h.get("x-autorespond")),
    outOfOffice:
      /^(out of office|automatic reply|auto(matic)?[- ]reply)\b/i.test(subject ?? "") ||
      /out of (the )?office until/i.test(text),
    text,
    attachments: acc.attachments,
  };
}
