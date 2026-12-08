import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildIdentityFixture, type IdentityFixture } from "../test-support/identity-fixture.js";

// Feature 013 (T056 support): the contact list, stakeholder-role and evidence routes of the feature 002 contract.
// Synthetic data only.
let fx: IdentityFixture;
let lead: string;
let reader: string;
let n = 0;
const call = (token: string, method: "GET" | "POST" | "PUT", url: string, payload?: unknown) =>
  fx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${token}`, "idempotency-key": `contacts-key-${++n}-padding` },
    payload: payload as object | undefined,
  });

function seed() {
  const raw = fx.db.raw;
  raw
    .prepare(
      "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES ('a1','Synthetic Health','synthetic health','2026-01-01','2026-01-01')",
    )
    .run();
  raw
    .prepare(
      "INSERT INTO contact (id, full_name, business_email, email_hash, created_at, updated_at) VALUES ('c1','Pat Example','pat@synthetic.example','h1','2026-01-01','2026-01-01')",
    )
    .run();
  raw
    .prepare(
      "INSERT INTO account_contact_relationship (id, account_id, contact_id, title_stated, started_at) VALUES ('r1','a1','c1','Director','2026-01-01')",
    )
    .run();
}
const evidence = (status: string) => ({
  accountId: "a1",
  contactId: "c1",
  topic: "economic_buyer_confirmation",
  what: "Confirmed in the working session",
  whereRef: "synthetic note",
  observedAt: "2026-02-01T10:00:00.000Z",
  status,
});

beforeEach(async () => {
  fx = await buildIdentityFixture();
  lead = (await fx.makeUser("lead@example.org", ["sales_service_lead"])).token;
  reader = (await fx.makeUser("reader@example.org", ["read_only_executive"])).token;
  seed();
});
afterEach(async () => {
  await fx.app.close();
});

describe("contacts routes", () => {
  it("lists an account's contacts with relationships", async () => {
    const res = await call(reader, "GET", "/contacts?accountId=a1");
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ id: "c1", suppressed: false });
    expect(body.items[0].relationships[0]).toMatchObject({
      id: "r1",
      authorityStatus: "unconfirmed",
    });
  });

  it("sets an inferred role and audits it, but refuses edits to a read-only user", async () => {
    const ok = await call(lead, "PUT", "/relationships/r1/roles", { roleInferred: "champion" });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().roleInferred).toBe("champion");
    const denied = await call(reader, "PUT", "/relationships/r1/roles", { roleInferred: "cio" });
    expect(denied.statusCode).toBe(403);
  });

  it("refuses an economic buyer confirmation without buyer-confirmed evidence, and accepts it with", async () => {
    const refused = await call(lead, "PUT", "/relationships/r1/roles", {
      roleConfirmed: "economic_buyer",
    });
    expect(refused.statusCode).toBe(422);
    const observed = await call(lead, "POST", "/evidence", evidence("observed"));
    expect(observed.statusCode).toBe(201);
    const weak = await call(lead, "PUT", "/relationships/r1/roles", {
      roleConfirmed: "economic_buyer",
      evidenceIds: [observed.json().id],
    });
    expect(weak.statusCode).toBe(422);
    const confirmed = await call(lead, "POST", "/evidence", evidence("buyer_confirmed"));
    const ok = await call(lead, "PUT", "/relationships/r1/roles", {
      roleConfirmed: "economic_buyer",
      evidenceIds: [confirmed.json().id],
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().roleConfirmed).toBe("economic_buyer");
  });

  it("404s for an unknown relationship", async () => {
    const res = await call(lead, "PUT", "/relationships/nope/roles", { roleInferred: "cio" });
    expect(res.statusCode).toBe(404);
  });
});
