import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FakeCertificates,
  FakeContactEnrichment,
  FakeCrm,
  FakeEmail,
  FakeFileStorage,
  FakePdfRenderer,
  FakePublicData,
  HttpsCertificates,
  LocalFileStorage,
  MailpitEmail,
} from "../../src/index.js";
import {
  certificatesContract,
  crmContract,
  emailContract,
  enrichmentContract,
  fileStorageContract,
  pdfContract,
  publicDataContract,
} from "./services-suite.js";

// Task T133 (FR-036, FR-037, SC-010): every provider interface has a fake, and every fake (plus each adapter
// that can be driven without the network) passes the shared contract suite. Synthetic data only.

const PEM = "-----BEGIN CERTIFICATE-----\nU1lOVEhFVElD\n-----END CERTIFICATE-----\n";
const CERT_URL = "https://sns.us-east-1.amazonaws.com/SimpleNotificationService-synthetic.pem";

describe("EmailProvider contract", () => {
  emailContract("fake", () => new FakeEmail());
  emailContract(
    "mailpit (fake fetch)",
    () =>
      new MailpitEmail({
        url: "http://localhost:8025/",
        production: false,
        fetch: (async () =>
          new Response(JSON.stringify({ ID: "mp-1" }), {
            status: 200,
          })) as unknown as typeof fetch,
      }),
  );
});

describe("CrmProvider contract", () => {
  crmContract("fake", () => new FakeCrm());
});

describe("FileStorageProvider contract", () => {
  fileStorageContract("fake", async () => new FakeFileStorage("test-signing-secret-0123456789"));
  fileStorageContract(
    "local disk",
    async () =>
      new LocalFileStorage(
        await mkdtemp(join(tmpdir(), "gtm-files-")),
        "test-signing-secret-0123456789",
      ),
  );
});

describe("CertificateFetcher contract", () => {
  certificatesContract("fake", () => {
    const provider = new FakeCertificates();
    provider.register(CERT_URL, PEM);
    return { provider, knownCertUrl: CERT_URL };
  });
  certificatesContract("https (fake fetch)", () => ({
    provider: new HttpsCertificates({
      fetch: (async () =>
        new Response(PEM, {
          status: 200,
          headers: { "content-type": "application/x-pem-file" },
        })) as unknown as typeof fetch,
    }),
    knownCertUrl: CERT_URL,
  }));
});

describe("PdfRenderer contract", () => {
  pdfContract("fake", () => new FakePdfRenderer());
});

describe("PublicDataProvider contract", () => {
  publicDataContract("fake", () => ({
    provider: new FakePublicData([
      {
        domain: "northvale-hie.example",
        name: "Northvale Health Information Exchange",
        orgTypeHint: "health_information_exchange",
        geography: "Midwest region",
        staffedBeds: null,
        source: "synthetic-register:northvale",
      },
    ]),
    knownDomain: "northvale-hie.example",
  }));

  it("the fake reports scripted outages as retryable and records lookups", async () => {
    const fake = new FakePublicData();
    fake.failNext();
    expect(await fake.lookupOrganisation("northvale-hie.example")).toEqual({
      ok: false,
      error: { code: "unavailable", retryable: true },
    });
    expect(fake.lookups).toEqual(["northvale-hie.example"]);
  });
});

describe("ContactEnrichmentProvider contract", () => {
  enrichmentContract("fake", () => ({
    provider: new FakeContactEnrichment([
      {
        accountDomain: "northvale-hie.example",
        businessEmail: "alex.interop@northvale-hie.example",
        fullName: "Alex Interop",
        title: "Director of Interoperability",
        department: "Data Operations",
        profileUrl: "https://profiles.example/alex-interop",
        source: "synthetic-directory:alex",
      },
    ]),
    known: { domain: "northvale-hie.example", email: "alex.interop@northvale-hie.example" },
  }));

  it("the fake refuses a personal mailbox before any lookup", async () => {
    const fake = new FakeContactEnrichment();
    await fake.lookupContact({
      accountDomain: "northvale-hie.example",
      businessEmail: "pat@gmail.com",
    });
    expect(fake.lookups).toEqual([]);
  });
});
