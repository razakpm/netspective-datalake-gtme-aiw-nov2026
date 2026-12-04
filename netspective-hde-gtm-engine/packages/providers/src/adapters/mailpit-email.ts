import { randomUUID } from "node:crypto";
import { ok, type ProviderResult } from "../interfaces/result.js";
import {
  emailFail,
  precheckEmail,
  type DomainCheck,
  type EmailAccepted,
  type EmailProvider,
  type EmailRequest,
} from "../interfaces/email.js";
import { guardedCall } from "../wrapper.js";

// Mailpit (feature 009, research R-13): a local mail catcher for development. Messages are posted to its
// HTTP send API and never leave the machine. Refused in production. Every domain reads as verified.

export interface MailpitEmailOptions {
  url: string;
  production: boolean;
  fetch?: typeof globalThis.fetch | undefined;
  now?: (() => Date) | undefined;
}

export class MailpitEmail implements EmailProvider {
  readonly name = "mailpit" as const;
  constructor(private readonly o: MailpitEmailOptions) {}

  async send(request: EmailRequest): Promise<ProviderResult<EmailAccepted>> {
    return guardedCall<EmailAccepted>({
      provider: this.name,
      operation: "send",
      correlationId: request.correlationId ?? null,
      payload: { subject: request.subject, html: request.html, text: request.text },
      call: async () => {
        if (this.o.production) return emailFail("send_refused");
        const refused = precheckEmail(request);
        if (refused) return emailFail(refused);
        // Mailpit keeps the Message-ID it is given, so replies in development can be matched by thread.
        const messageIdHeader = `<${randomUUID()}@mailpit.local>`;
        let res: Response;
        try {
          res = await (this.o.fetch ?? globalThis.fetch)(
            `${this.o.url.replace(/\/$/, "")}/api/v1/send`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                From: { Email: request.from.address, Name: request.from.name ?? "" },
                To: [{ Email: request.to }],
                ReplyTo: [{ Email: request.replyTo }],
                Subject: request.subject,
                Text: request.text,
                HTML: request.html,
                Headers: { ...request.headers, "Message-ID": messageIdHeader },
                Tags: Object.values(request.tags),
              }),
            },
          );
        } catch {
          return emailFail("connection_refused");
        }
        if (res.status >= 500) return emailFail("provider_unavailable");
        if (!res.ok) return emailFail("invalid_content");
        const body = (await res.json().catch(() => ({}))) as { ID?: string };
        if (!body.ID) return emailFail("provider_exception");
        return ok({
          providerMessageId: body.ID,
          acceptedAt: (this.o.now ?? (() => new Date()))().toISOString(),
          messageIdHeader,
        });
      },
    });
  }

  async checkDomain(): Promise<ProviderResult<DomainCheck>> {
    return ok({ verified: !this.o.production, dkimVerified: !this.o.production });
  }
}
