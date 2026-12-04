import { fail, type ProviderError, type ProviderResult } from "./result.js";

// Email provider interface (feature 009, research R-13). A request carries the rendered message, the two
// unsubscribe headers and identifier-only tags. Every failure is a typed result of one of three classes:
// `retryable` (nothing was sent: throttled, unavailable, refused before sending), `permanent` (it will never
// be sent as is) and `ambiguous` (the request may have been sent: a timeout or reset after sending). An
// ambiguous failure is never retried blindly.

export interface EmailAddress {
  name?: string | undefined;
  address: string;
}

export interface EmailRequest {
  from: EmailAddress;
  replyTo: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Must include `List-Unsubscribe` and `List-Unsubscribe-Post`. */
  headers: Record<string, string>;
  template?: { name: string; variables: Record<string, string> } | undefined;
  /** Identifiers only (message, campaign, recipient); never an address, name or text. */
  tags: Record<string, string>;
  correlationId?: string | null | undefined;
}

export interface EmailAccepted {
  providerMessageId: string;
  acceptedAt: string;
  /** The `Message-ID` header value the message went out with, for matching replies (feature 010). */
  messageIdHeader?: string | undefined;
}

export interface DomainCheck {
  verified: boolean;
  dkimVerified: boolean;
}

export interface EmailProvider {
  /** `fake`, `mailpit` or `ses`: stored with every attempt and message. */
  readonly name: "fake" | "mailpit" | "ses";
  send(request: EmailRequest): Promise<ProviderResult<EmailAccepted>>;
  checkDomain(domain: string): Promise<ProviderResult<DomainCheck>>;
}

export type EmailErrorClass = "retryable" | "permanent" | "ambiguous";

/** The error codes each adapter maps its failures to, by class. */
export const EMAIL_ERROR_CODES = {
  retryable: ["throttled", "provider_unavailable", "connection_refused", "rate_limited"],
  permanent: [
    "rejected_address",
    "identity_unverified",
    "invalid_content",
    "missing_unsubscribe_headers",
    "missing_text_body",
    "phi_blocked",
    "unauthorised",
    "send_refused",
  ],
  ambiguous: ["timeout", "connection_reset", "provider_exception"],
} as const satisfies Record<EmailErrorClass, readonly string[]>;
export type EmailErrorCode = (typeof EMAIL_ERROR_CODES)[EmailErrorClass][number];

/** The class of a provider error; an unknown code is treated as ambiguous so it is never re-sent blindly. */
export function emailErrorClass(error: ProviderError): EmailErrorClass {
  for (const cls of ["retryable", "permanent", "ambiguous"] as const) {
    if ((EMAIL_ERROR_CODES[cls] as readonly string[]).includes(error.code)) return cls;
  }
  return "ambiguous";
}

export const emailFail = (code: EmailErrorCode): ProviderResult<never> =>
  fail(code, (EMAIL_ERROR_CODES.retryable as readonly string[]).includes(code));

const TAG_VALUE = /^[A-Za-z0-9_.:-]{1,128}$/;

/** Checks every adapter applies before sending: both unsubscribe headers, a text body, identifier tags. */
export function precheckEmail(request: EmailRequest): EmailErrorCode | null {
  const headers = Object.fromEntries(
    Object.entries(request.headers).map(([k, v]) => [k.toLowerCase(), v]),
  );
  if (
    !headers["list-unsubscribe"] ||
    headers["list-unsubscribe-post"] !== "List-Unsubscribe=One-Click"
  ) {
    return "missing_unsubscribe_headers";
  }
  if (request.text.trim() === "") return "missing_text_body";
  for (const [k, v] of Object.entries(request.tags)) {
    if (!TAG_VALUE.test(k) || !TAG_VALUE.test(v) || v.includes("@")) return "invalid_content";
  }
  return null;
}
