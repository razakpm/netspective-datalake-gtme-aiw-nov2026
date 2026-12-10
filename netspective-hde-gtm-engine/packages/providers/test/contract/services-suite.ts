import { expect, it } from "vitest";
import type {
  CertificateFetcher,
  ContactEnrichmentProvider,
  CrmOpportunityPush,
  CrmProvider,
  EmailProvider,
  EmailRequest,
  FileStorageProvider,
  PdfRenderer,
  PublicDataProvider,
} from "../../src/index.js";

// Shared contract suites for the remaining provider interfaces (feature 001 FR-036, FR-037, task T133). Each
// suite runs against every implementation that can be driven without the network. A provider error is a typed
// value; a provider never throws. Synthetic data only (example.org / .example).

const neverThrows = async <T>(call: () => Promise<T>): Promise<T> => {
  let result: T | undefined;
  await expect(
    (async () => {
      result = await call();
    })(),
  ).resolves.toBeUndefined();
  return result as T;
};

export const emailRequest = (over: Partial<EmailRequest> = {}): EmailRequest => ({
  from: { name: "Netspective", address: "team@mail.example.org" },
  replyTo: "replies@example.org",
  to: "alex.interop@northvale-hie.example",
  subject: "A practical note",
  html: "<p>Hello</p>",
  text: "Hello",
  headers: {
    "List-Unsubscribe": "<https://x.example/u>",
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  },
  tags: { message_id: "m1" },
  ...over,
});

export function emailContract(name: string, make: () => EmailProvider) {
  it(`${name}: accepts a complete message and returns the provider message id`, async () => {
    const r = await neverThrows(() => make().send(emailRequest()));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.providerMessageId.length).toBeGreaterThan(0);
      expect(Number.isNaN(Date.parse(r.value.acceptedAt))).toBe(false);
    }
  });
  it(`${name}: refuses a message without one-click unsubscribe headers or a text body`, async () => {
    const noHeaders = await neverThrows(() => make().send(emailRequest({ headers: {} })));
    expect(noHeaders).toMatchObject({ ok: false, error: { code: "missing_unsubscribe_headers" } });
    const noText = await neverThrows(() => make().send(emailRequest({ text: " " })));
    expect(noText).toMatchObject({ ok: false, error: { code: "missing_text_body" } });
  });
  it(`${name}: refuses PHI-like content before it leaves`, async () => {
    const r = await neverThrows(() =>
      make().send(
        emailRequest({ text: "Patient MRN: 00987654 DOB: 02/29/1904 Casey Canaryfield" }),
      ),
    );
    expect(r.ok).toBe(false);
  });
  it(`${name}: answers a domain check with a typed result`, async () => {
    const r = await neverThrows(() => make().checkDomain("mail.example.org"));
    if (r.ok) expect(typeof r.value.verified).toBe("boolean");
    else expect(typeof r.error.code).toBe("string");
  });
}

const push = (over: Partial<CrmOpportunityPush> = {}): CrmOpportunityPush => ({
  reference: "opp-1",
  accountName: "Northvale Health Information Exchange",
  stage: "qualified",
  occurredAt: "2026-12-01T00:00:00.000Z",
  reasonCode: null,
  value: null,
  ...over,
});

export function crmContract(name: string, make: () => CrmProvider) {
  it(`${name}: upserts an opportunity and is idempotent by key`, async () => {
    const crm = make();
    const first = await neverThrows(() => crm.upsertOpportunity(push(), "key-1"));
    const again = await neverThrows(() => crm.upsertOpportunity(push(), "key-1"));
    expect(first.ok && again.ok).toBe(true);
    if (first.ok && again.ok) expect(again.value.crmRef).toBe(first.value.crmRef);
  });
  it(`${name}: refuses a field outside the allowed payload`, async () => {
    const r = await neverThrows(() =>
      make().upsertOpportunity({ ...push(), contactEmail: "x@example.org" } as never, "key-2"),
    );
    expect(r).toMatchObject({ ok: false, error: { code: "payload_not_allowed" } });
  });
}

export function fileStorageContract(name: string, make: () => Promise<FileStorageProvider>) {
  const read = async (s: FileStorageProvider, key: string) => {
    const f = await s.get(key);
    if (!f) return null;
    const chunks: Buffer[] = [];
    for await (const c of f.stream) chunks.push(Buffer.from(c as Buffer));
    return Buffer.concat(chunks).toString();
  };
  it(`${name}: stores, reads back, refuses to overwrite without asking, and deletes`, async () => {
    const s = await make();
    expect(await s.put("note.txt", Buffer.from("one"), "text/plain")).toEqual({ ok: true });
    expect(await read(s, "note.txt")).toBe("one");
    expect(await s.put("note.txt", Buffer.from("two"), "text/plain")).toEqual({
      ok: false,
      reason: "exists",
    });
    expect(await s.put("note.txt", Buffer.from("two"), "text/plain", { overwrite: true })).toEqual({
      ok: true,
    });
    expect(await read(s, "note.txt")).toBe("two");
    expect(await s.delete("note.txt")).toBe(true);
    expect(await s.get("note.txt")).toBeNull();
  });
  it(`${name}: refuses unsafe keys`, async () => {
    const s = await make();
    for (const key of ["../escape.txt", "/abs.txt", ".hidden", "a/b.txt", ""]) {
      expect(await s.put(key, Buffer.from("x"), "text/plain")).toEqual({
        ok: false,
        reason: "unsafe_key",
      });
      expect(await s.get(key)).toBeNull();
    }
  });
  it(`${name}: signs links that verify until they expire and cannot be altered`, async () => {
    const s = await make();
    const now = new Date("2026-12-10T00:00:00Z");
    const token = s.sign("note.txt", new Date(now.getTime() + 60_000));
    expect(s.verify(token, now)).toMatchObject({ ok: true, key: "note.txt" });
    expect(s.verify(token, new Date(now.getTime() + 61_000))).toEqual({
      ok: false,
      reason: "expired",
    });
    expect(s.verify(`${token}x`, now)).toEqual({ ok: false, reason: "invalid" });
  });
}

export function certificatesContract(
  name: string,
  make: () => { provider: CertificateFetcher; knownCertUrl: string },
) {
  it(`${name}: fetches an allowed certificate address`, async () => {
    const { provider, knownCertUrl } = make();
    const r = await neverThrows(() => provider.fetch(knownCertUrl));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.pem).toContain("BEGIN CERTIFICATE");
  });
  it(`${name}: refuses any address outside the allow list without calling out`, async () => {
    const { provider } = make();
    for (const url of [
      "https://evil.example/cert.pem",
      "http://sns.us-east-1.amazonaws.com/a.pem",
      "https://sns.us-east-1.amazonaws.com/../a.pem",
    ]) {
      expect(await neverThrows(() => provider.fetch(url))).toMatchObject({
        ok: false,
        error: { code: "url_not_allowed" },
      });
    }
    expect(
      await neverThrows(() => provider.visit("https://evil.example/?Action=ConfirmSubscription")),
    ).toMatchObject({ ok: false, error: { code: "url_not_allowed" } });
  });
}

export function pdfContract(name: string, make: () => PdfRenderer) {
  it(`${name}: renders HTML to PDF bytes with a page count`, async () => {
    const r = await neverThrows(() => make().render("<h1>One page</h1><p>Short.</p>"));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.bytes.subarray(0, 5).toString()).toBe("%PDF-");
      expect(r.value.pages).toBeGreaterThanOrEqual(1);
    }
  });
}

export function publicDataContract(
  name: string,
  make: () => { provider: PublicDataProvider; knownDomain: string },
) {
  it(`${name}: returns organisation facts with their source`, async () => {
    const { provider, knownDomain } = make();
    const r = await neverThrows(() => provider.lookupOrganisation(knownDomain));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.domain).toBe(knownDomain);
      expect(r.value.source.length).toBeGreaterThan(0);
      expect(Object.keys(r.value).sort()).toEqual(
        [
          "domain",
          "geography",
          "name",
          "orgTypeHint",
          "retrievedAt",
          "source",
          "staffedBeds",
        ].sort(),
      );
    }
  });
  it(`${name}: answers not_found and invalid_domain as typed errors`, async () => {
    const { provider } = make();
    expect(
      await neverThrows(() => provider.lookupOrganisation("unknown-org.example")),
    ).toMatchObject({ ok: false, error: { code: "not_found" } });
    for (const bad of ["https://x.example/", "x.example:80", "not a domain", ""]) {
      expect(await neverThrows(() => provider.lookupOrganisation(bad))).toMatchObject({
        ok: false,
        error: { code: "invalid_domain" },
      });
    }
  });
}

export function enrichmentContract(
  name: string,
  make: () => { provider: ContactEnrichmentProvider; known: { domain: string; email: string } },
) {
  it(`${name}: returns business role facts with their source and nothing personal`, async () => {
    const { provider, known } = make();
    const r = await neverThrows(() =>
      provider.lookupContact({ accountDomain: known.domain, businessEmail: known.email }),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(Object.keys(r.value).sort()).toEqual(
        ["department", "profileUrl", "retrievedAt", "source", "title"].sort(),
      );
      if (r.value.profileUrl) expect(r.value.profileUrl.startsWith("https://")).toBe(true);
    }
  });
  it(`${name}: refuses an email off the organisation's domain and an empty request`, async () => {
    const { provider, known } = make();
    expect(
      await neverThrows(() =>
        provider.lookupContact({ accountDomain: known.domain, businessEmail: "someone@gmail.com" }),
      ),
    ).toMatchObject({ ok: false, error: { code: "domain_mismatch" } });
    expect(
      await neverThrows(() => provider.lookupContact({ accountDomain: known.domain })),
    ).toMatchObject({ ok: false, error: { code: "invalid_request" } });
  });
  it(`${name}: answers not_found as a typed error`, async () => {
    const { provider, known } = make();
    expect(
      await neverThrows(() =>
        provider.lookupContact({ accountDomain: known.domain, fullName: "Nobody Known" }),
      ),
    ).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
}
