import { CRM_PUSH_FIELDS, type CrmOpportunityPush, type CrmProvider } from "../interfaces/crm.js";
import { fail, ok, type ProviderResult } from "../interfaces/result.js";

// In-memory CRM for tests and development (feature 012): records every call it actually makes, is idempotent by key,
// refuses any field outside the allowed payload, and can be scripted to fail. It never sends anything anywhere.

export class FakeCrm implements CrmProvider {
  readonly name = "fake-crm";
  /** Every call that reached the CRM (a replayed idempotency key is not a second call). */
  readonly calls: { idempotencyKey: string; push: CrmOpportunityPush }[] = [];
  private readonly byKey = new Map<string, string>();
  private readonly byReference = new Map<string, string>();
  private failures = 0;
  private always = false;
  private retryable = true;
  private seq = 0;

  /** Make the next `n` calls fail. */
  failNext(n: number, retryable = true): void {
    this.failures = n;
    this.retryable = retryable;
  }
  /** Make every call fail until `recover`. */
  failAll(retryable = true): void {
    this.always = true;
    this.retryable = retryable;
  }
  recover(): void {
    this.always = false;
    this.failures = 0;
  }

  async upsertOpportunity(
    push: CrmOpportunityPush,
    idempotencyKey: string,
  ): Promise<ProviderResult<{ crmRef: string }>> {
    if (Object.keys(push).some((k) => !(CRM_PUSH_FIELDS as readonly string[]).includes(k))) {
      return fail("payload_not_allowed");
    }
    if (this.always || this.failures > 0) {
      if (this.failures > 0) this.failures -= 1;
      return fail("crm_unavailable", this.retryable);
    }
    const replay = this.byKey.get(idempotencyKey);
    if (replay) return ok({ crmRef: replay });
    const crmRef =
      push.crmRef ??
      this.byReference.get(push.reference) ??
      `crm-${String(++this.seq).padStart(4, "0")}`;
    this.byKey.set(idempotencyKey, crmRef);
    this.byReference.set(push.reference, crmRef);
    this.calls.push({ idempotencyKey, push });
    return ok({ crmRef });
  }
}
