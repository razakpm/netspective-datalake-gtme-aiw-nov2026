import { createHash, createHmac } from "node:crypto";
import { ok, type ProviderResult } from "../interfaces/result.js";
import {
  emailFail,
  precheckEmail,
  type DomainCheck,
  type EmailAccepted,
  type EmailProvider,
  type EmailRequest,
} from "../interfaces/email.js";
import { guardedCall, type ProviderCallLog } from "../wrapper.js";

// Amazon SES v2 over its REST API (feature 009, research R-13, ADR-023): SendEmail with
// Content.Simple.Headers (so the List-Unsubscribe pair is sent as given) and GetEmailIdentity. Requests are
// signed with AWS Signature Version 4 using node:crypto and fetch: no SDK, no new dependency. Credentials
// come from the constructor only and never reach a log line, an error or a request body. Failures map to
// the three classes: retryable (throttled, unavailable, refused before sending), permanent (rejected,
// identity not verified, invalid), ambiguous (timeout or reset after the request may have been sent).

export interface SesEmailOptions {
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  fetch?: typeof globalThis.fetch | undefined;
  timeoutMs?: number | undefined;
  now?: (() => Date) | undefined;
  log?: ((line: ProviderCallLog) => void) | undefined;
}

const hex = (b: Buffer | string) =>
  typeof b === "string" ? createHash("sha256").update(b, "utf8").digest("hex") : b.toString("hex");
const hmac = (key: Buffer | string, data: string) =>
  createHmac("sha256", key).update(data, "utf8").digest();

export interface SignInput {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
  region: string;
  service: string;
  accessKeyId: string;
  secretAccessKey: string;
  now: Date;
}

/** AWS Signature Version 4. Returns the headers to send (with x-amz-date and Authorization). */
export function sigV4Sign(i: SignInput): Record<string, string> {
  const url = new URL(i.url);
  const amzDate = i.now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const dateStamp = amzDate.slice(0, 8);
  const headers: Record<string, string> = { ...i.headers, host: url.host, "x-amz-date": amzDate };
  const names = Object.keys(headers)
    .map((k) => k.toLowerCase())
    .sort();
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const canonicalHeaders = names
    .map((k) => `${k}:${String(lower[k]).trim().replace(/\s+/g, " ")}\n`)
    .join("");
  const signedHeaders = names.join(";");
  const query = [...url.searchParams.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  const path = url.pathname
    .split("/")
    .map((seg) => encodeURIComponent(decodeURIComponent(seg)))
    .join("/");
  const canonicalRequest = [
    i.method,
    path || "/",
    query,
    canonicalHeaders,
    signedHeaders,
    hex(i.body),
  ].join("\n");
  const scope = `${dateStamp}/${i.region}/${i.service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, hex(canonicalRequest)].join("\n");
  const kDate = hmac(`AWS4${i.secretAccessKey}`, dateStamp);
  const kSigning = hmac(hmac(hmac(kDate, i.region), i.service), "aws4_request");
  const signature = hex(hmac(kSigning, stringToSign));
  return {
    ...headers,
    Authorization: `AWS4-HMAC-SHA256 Credential=${i.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

type Sent =
  { status: number; body: Record<string, unknown> } | { error: "refused" | "timeout" | "reset" };

export class SesEmail implements EmailProvider {
  readonly name = "ses" as const;
  private readonly base: string;
  constructor(private readonly o: SesEmailOptions) {
    if (!/^[a-z]{2}(-[a-z]+)+-\d$/.test(o.region)) throw new Error("invalid SES region");
    this.base = `https://email.${o.region}.amazonaws.com`;
  }

  private async request(method: "GET" | "POST", path: string, body: unknown): Promise<Sent> {
    const payload = body === undefined ? "" : JSON.stringify(body);
    const headers = sigV4Sign({
      method,
      url: `${this.base}${path}`,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: payload,
      region: this.o.region,
      service: "ses",
      accessKeyId: this.o.accessKeyId,
      secretAccessKey: this.o.secretAccessKey,
      now: (this.o.now ?? (() => new Date()))(),
    });
    delete headers["host"];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.o.timeoutMs ?? 15_000);
    let sent = false;
    try {
      const fetcher = this.o.fetch ?? globalThis.fetch;
      sent = true;
      const res = await fetcher(`${this.base}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: payload }),
        signal: controller.signal,
      });
      const text = await res.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        parsed = {};
      }
      return { status: res.status, body: parsed };
    } catch (error) {
      const code =
        (error as { cause?: { code?: string } }).cause?.code ?? (error as { code?: string }).code;
      if ((error as Error).name === "AbortError") return { error: "timeout" };
      if (code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "EAI_AGAIN" || !sent)
        return { error: "refused" };
      return { error: "reset" };
    } finally {
      clearTimeout(timer);
    }
  }

  private failure(r: Sent): ProviderResult<never> {
    if ("error" in r) {
      return emailFail(
        r.error === "refused"
          ? "connection_refused"
          : r.error === "timeout"
            ? "timeout"
            : "connection_reset",
      );
    }
    const type = String(r.body["__type"] ?? r.body["code"] ?? "");
    if (r.status === 429 || /TooManyRequests|Throttl|LimitExceeded/i.test(type))
      return emailFail("throttled");
    if (r.status === 503) return emailFail("provider_unavailable");
    if (r.status >= 500) return emailFail("provider_exception");
    if (r.status === 401 || r.status === 403) return emailFail("unauthorised");
    if (/MailFromDomainNotVerified|NotFound|AccountSuspended|SendingPaused/i.test(type))
      return emailFail("identity_unverified");
    if (/MessageRejected/i.test(type)) return emailFail("rejected_address");
    return emailFail("invalid_content");
  }

  async send(request: EmailRequest): Promise<ProviderResult<EmailAccepted>> {
    return guardedCall<EmailAccepted>({
      provider: this.name,
      operation: "send",
      correlationId: request.correlationId ?? null,
      payload: { subject: request.subject, html: request.html, text: request.text },
      log: this.o.log,
      call: async () => {
        const refused = precheckEmail(request);
        if (refused) return emailFail(refused);
        const from = request.from.name
          ? `"${request.from.name.replace(/["\\\r\n]/g, "")}" <${request.from.address}>`
          : request.from.address;
        const r = await this.request("POST", "/v2/email/outbound-emails", {
          FromEmailAddress: from,
          Destination: { ToAddresses: [request.to] },
          ReplyToAddresses: [request.replyTo],
          Content: {
            Simple: {
              Subject: { Data: request.subject, Charset: "UTF-8" },
              Body: {
                Text: { Data: request.text, Charset: "UTF-8" },
                Html: { Data: request.html, Charset: "UTF-8" },
              },
              Headers: Object.entries(request.headers).map(([Name, Value]) => ({ Name, Value })),
            },
          },
          EmailTags: Object.entries(request.tags).map(([Name, Value]) => ({ Name, Value })),
        });
        if ("error" in r || r.status !== 200) return this.failure(r);
        const id = r.body["MessageId"];
        if (typeof id !== "string" || id.length === 0) return emailFail("provider_exception");
        return ok({
          providerMessageId: id,
          acceptedAt: (this.o.now ?? (() => new Date()))().toISOString(),
          // SES builds the Message-ID header from its message id and the region.
          messageIdHeader: `<${id}@${this.o.region}.amazonses.com>`,
        });
      },
    });
  }

  async checkDomain(domain: string): Promise<ProviderResult<DomainCheck>> {
    if (!/^[a-z0-9.-]{3,253}$/i.test(domain)) return emailFail("invalid_content");
    const r = await this.request(
      "GET",
      `/v2/email/identities/${encodeURIComponent(domain)}`,
      undefined,
    );
    if ("error" in r) return this.failure(r);
    if (r.status === 404) return ok({ verified: false, dkimVerified: false });
    if (r.status !== 200) return this.failure(r);
    const dkim = r.body["DkimAttributes"] as { Status?: string } | undefined;
    return ok({
      verified: r.body["VerifiedForSendingStatus"] === true,
      dkimVerified: dkim?.Status === "SUCCESS",
    });
  }
}
