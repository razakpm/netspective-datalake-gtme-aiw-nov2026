import { describe, expect, it } from "vitest";
import { validateContactRow, type RawContactRow } from "../../src/contacts/validate-contact-row.js";

// Feature 002 T090 (spec FR-011 to FR-015): contact import row rules. Synthetic data only.
const lists = {
  sources: new Set(["public_directory", "referral"]),
  bases: new Set(["b2b_legitimate_interest", "consent"]),
  personalDomains: new Set(["gmail.com"]),
};
const row = (over: Partial<RawContactRow> = {}): RawContactRow => ({
  name: "Alex Interop",
  title: "Director",
  department: "Data",
  business_email: "Alex.Interop@northvale-hie.example",
  profile_url: "https://profiles.example/alex",
  account: "northvale-hie.example",
  source: "public_directory",
  basis: "b2b_legitimate_interest",
  documented_origin: "Leadership page",
  ...over,
});
const reasons = (over: Partial<RawContactRow>) => {
  const r = validateContactRow(row(over), lists);
  return r.ok ? [] : r.reasons;
};

describe("validateContactRow", () => {
  it("accepts a complete row and canonicalises the email", () => {
    const r = validateContactRow(row(), lists);
    expect(r.ok && r.value.email).toBe("alex.interop@northvale-hie.example");
  });
  it("requires a source and a basis, each from the configured list", () => {
    expect(reasons({ source: "" })).toContain("missing_source");
    expect(reasons({ basis: " " })).toContain("missing_basis");
    expect(reasons({ source: "scraped" })).toContain("source_not_listed");
    expect(reasons({ basis: "because" })).toContain("basis_not_listed");
  });
  it("requires a documented origin and an account reference", () => {
    expect(reasons({ documented_origin: "" })).toContain("missing_origin");
    expect(reasons({ account: "" })).toContain("missing_account");
  });
  it("rejects personal mailboxes and malformed addresses", () => {
    expect(reasons({ business_email: "someone@gmail.com" })).toEqual(["personal_email"]);
    expect(reasons({ business_email: "not-an-email" })).toEqual(["email_invalid"]);
  });
  it("identifies by name when there is no email, and needs one of the two", () => {
    expect(validateContactRow(row({ business_email: "" }), lists).ok).toBe(true);
    expect(reasons({ business_email: "", name: "" })).toEqual(["identity_required"]);
  });
  it("requires https profile URLs and bounds field lengths", () => {
    expect(reasons({ profile_url: "http://profiles.example/x" })).toEqual([
      "profile_url_not_https",
    ]);
    expect(reasons({ title: "x".repeat(201) })).toEqual(["title_too_long"]);
  });
});
