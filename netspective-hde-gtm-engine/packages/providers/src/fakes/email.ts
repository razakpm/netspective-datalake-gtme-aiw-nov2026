import { ok, type ProviderResult } from "../interfaces/result.js";
import {
  emailFail,
  precheckEmail,
  type DomainCheck,
  type EmailAccepted,
  type EmailErrorCode,
  type EmailProvider,
  type EmailRequest,
} from "../interfaces/email.js";
import { guardedCall } from "../wrapper.js";

// In-memory email provider for tests and development (feature 009, research R-13). It records every request
// it accepts and can be scripted to fail in each class, to be slow, and to report domains verified or not.

export class FakeEmail implements EmailProvider {
  readonly name = "fake" as const;
  /** Every accepted request, in order. */
  readonly sent: (EmailRequest & { providerMessageId: string })[] = [];
  /** Every request received, accepted or not. */
  readonly requests: EmailRequest[] = [];
  private readonly script: EmailErrorCode[] = [];
  private persistent: EmailErrorCode | undefined;
  private readonly domains = new Map<string, DomainCheck>();
  private delayMs = 0;
  private sequence = 0;

  constructor(private readonly clock: () => Date = () => new Date()) {}

  /** The next `times` sends fail with this code (then sending recovers). */
  failNext(code: EmailErrorCode, times = 1): void {
    for (let i = 0; i < times; i++) this.script.push(code);
  }
  /** Every send fails with this code until `recover`. */
  failWith(code: EmailErrorCode): void {
    this.persistent = code;
  }
  recover(): void {
    this.persistent = undefined;
    this.script.length = 0;
  }
  slow(ms: number): void {
    this.delayMs = ms;
  }
  setDomain(domain: string, check: DomainCheck): void {
    this.domains.set(domain.toLowerCase(), check);
  }

  async send(request: EmailRequest): Promise<ProviderResult<EmailAccepted>> {
    return guardedCall<EmailAccepted>({
      provider: this.name,
      operation: "send",
      correlationId: request.correlationId ?? null,
      payload: { subject: request.subject, html: request.html, text: request.text },
      call: async () => {
        this.requests.push(request);
        if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs));
        const refused = precheckEmail(request);
        if (refused) return emailFail(refused);
        const scripted = this.script.shift() ?? this.persistent;
        if (scripted) return emailFail(scripted);
        const providerMessageId = `fake-msg-${++this.sequence}`;
        this.sent.push({ ...request, providerMessageId });
        return ok({
          providerMessageId,
          acceptedAt: this.clock().toISOString(),
          messageIdHeader: `<${providerMessageId}@fake.example>`,
        });
      },
    });
  }

  async checkDomain(domain: string): Promise<ProviderResult<DomainCheck>> {
    return ok(this.domains.get(domain.toLowerCase()) ?? { verified: false, dkimVerified: false });
  }
}
