import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildIdentityFixture, type IdentityFixture } from "../test-support/identity-fixture.js";

// Feature 002 convergence (tasks T090, T091, T096, T097): contact import with source and basis, conflicts
// through the review queue, suppression add / lift / eligibility, relationship end and erasure on request.
// Synthetic data only (tests/fixtures/synthetic-orgs).
const FIXTURES = join(import.meta.dirname, "../../../tests/fixtures/synthetic-orgs");
const csv = (name: string) => readFileSync(join(FIXTURES, name), "utf8");

let fx: IdentityFixture;
let operator: string;
let admin: string;
let reader: string;
let n = 0;

const send = (
  token: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  payload?: unknown,
  contentType = "application/json",
) =>
  fx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: {
      authorization: `Bearer ${token}`,
      "idempotency-key": `contacts-import-${++n}-padding`,
      ...(payload !== undefined ? { "content-type": contentType } : {}),
    },
    ...(payload !== undefined
      ? { payload: typeof payload === "string" ? payload : JSON.stringify(payload) }
      : {}),
  });
const importContacts = (text: string, dry = false) =>
  send(operator, "POST", `/contacts/import${dry ? "?dry_run=true" : ""}`, text, "text/csv");
const count = (sql: string, ...args: string[]) =>
  (fx.db.raw.prepare(sql).get(...args) as { c: number }).c;
const contactId = (email: string) =>
  (
    fx.db.raw.prepare("SELECT id FROM contact WHERE business_email = ?").get(email) as {
      id: string;
    }
  ).id;

beforeEach(async () => {
  fx = await buildIdentityFixture();
  operator = (await fx.makeUser("operator@example.org", ["gtm_operator"])).token;
  admin = (await fx.makeUser("admin@example.org", ["administrator"])).token;
  reader = (await fx.makeUser("reader@example.org", ["read_only_executive"])).token;
  const orgs = await send(
    operator,
    "POST",
    "/accounts/import",
    csv("organisations.csv"),
    "text/csv",
  );
  expect(orgs.statusCode).toBe(201);
});
afterEach(async () => {
  await fx.app.close();
});

describe("contact import", () => {
  it("creates contacts linked to their accounts with source and basis, and announces them", async () => {
    const res = await importContacts(csv("contacts.csv"));
    expect(res.statusCode).toBe(201);
    const run = res.json();
    const created = run.rows.filter((r: { outcome: string }) => r.outcome === "created");
    expect(created.length).toBeGreaterThan(0);
    const alex = contactId("alex.interop@northvale-hie.example");
    expect(count("SELECT count(*) c FROM contact_source WHERE contact_id = ?", alex)).toBe(1);
    expect(
      count(
        "SELECT count(*) c FROM outbox_event WHERE type = 'contact.identified' AND payload LIKE ?",
        `%${alex}%`,
      ),
    ).toBe(1);
    // The report holds outcomes and codes only, never the row content.
    expect(JSON.stringify(run)).not.toContain("alex.interop");
    const detail = await send(reader, "GET", `/contacts/${alex}`);
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({
      erased: false,
      suppressed: false,
      source: { source: "public_directory", basis: "b2b_legitimate_interest" },
    });
  });

  it("is idempotent: re-importing the same file changes nothing", async () => {
    await importContacts(csv("contacts.csv"));
    const before = count("SELECT count(*) c FROM contact");
    const audits = count("SELECT count(*) c FROM audit_event WHERE action LIKE 'contact.%'");
    const again = (await importContacts(csv("contacts.csv"))).json();
    const outcomes = new Set(again.rows.map((r: { outcome: string }) => r.outcome));
    expect(outcomes.has("created")).toBe(false);
    expect(outcomes.has("updated")).toBe(false);
    expect(count("SELECT count(*) c FROM contact")).toBe(before);
    expect(count("SELECT count(*) c FROM audit_event WHERE action LIKE 'contact.%'")).toBe(audits);
  });

  it("rejects bad rows with reasons, saves the valid one and queues a conflict without changing the record", async () => {
    await importContacts(csv("contacts.csv"));
    const run = (await importContacts(csv("contacts-invalid.csv"))).json();
    const byRow = (i: number) => run.rows.find((r: { rowNumber: number }) => r.rowNumber === i);
    expect(byRow(1)).toMatchObject({ outcome: "rejected", reasonCodes: ["missing_source"] });
    expect(byRow(2)).toMatchObject({ outcome: "rejected", reasonCodes: ["missing_basis"] });
    expect(byRow(3)).toMatchObject({ outcome: "rejected", reasonCodes: ["personal_email"] });
    expect(byRow(4)).toMatchObject({ outcome: "rejected", reasonCodes: ["unknown_account"] });
    expect(byRow(5)).toMatchObject({ outcome: "conflict", reasonCodes: ["title_differs"] });
    expect(byRow(6)).toMatchObject({ outcome: "created" });
    const alex = contactId("alex.interop@northvale-hie.example");
    const title = fx.db.raw
      .prepare("SELECT title_stated FROM account_contact_relationship WHERE contact_id = ?")
      .get(alex) as { title_stated: string };
    expect(title.title_stated).toBe("Director of Interoperability");
    expect(count("SELECT count(*) c FROM contact WHERE business_email LIKE 'someone@%'")).toBe(0);

    // Accepting the conflict applies the new title, audited.
    const item = (
      await send(operator, "GET", "/review-items?kind=contact_conflict&state=open")
    ).json().items[0];
    const decided = await send(operator, "POST", `/review-items/${item.id}/decision`, {
      decision: "accept",
      reason: "Confirmed with the organisation",
    });
    expect(decided.statusCode).toBe(200);
    expect(decided.json().state).toBe("accepted");
    const after = fx.db.raw
      .prepare("SELECT title_stated FROM account_contact_relationship WHERE contact_id = ?")
      .get(alex) as { title_stated: string };
    expect(after.title_stated).toBe("Chief Wizard");
    expect(
      count("SELECT count(*) c FROM audit_event WHERE action = 'contact.conflict.resolve'"),
    ).toBe(1);
  });

  it("dry run reports outcomes and saves nothing; a read-only user cannot import", async () => {
    const dry = await importContacts(csv("contacts.csv"), true);
    expect(dry.statusCode).toBe(200);
    expect(count("SELECT count(*) c FROM contact")).toBe(0);
    const denied = await send(reader, "POST", "/contacts/import", csv("contacts.csv"), "text/csv");
    expect(denied.statusCode).toBe(403);
  });

  it("rejects a PHI-like row without storing or echoing its content", async () => {
    const text =
      "name,title,department,business_email,profile_url,account,source,basis,documented_origin\n" +
      "Synthetic Person,Analyst,Data,syn.person@northvale-hie.example,,northvale-hie.example,public_directory,b2b_legitimate_interest,SSN 123-45-6789\n";
    const run = (await importContacts(text)).json();
    expect(run.rows[0].outcome).toBe("rejected");
    expect(run.rows[0].reasonCodes[0]).toMatch(/^phi_guard:/);
    expect(JSON.stringify(run)).not.toContain("123-45-6789");
    expect(count("SELECT count(*) c FROM contact")).toBe(0);
  });
});

describe("suppression", () => {
  it("any signed-in user suppresses; it holds after re-import; only an administrator lifts it", async () => {
    await importContacts(csv("contacts.csv"));
    const pat = contactId("pat.unsubscribed@example.org");
    const added = await send(reader, "POST", "/suppressions", {
      scope: "contact",
      contactId: pat,
      reason: "Asked not to be contacted",
    });
    expect(added.statusCode).toBe(201);
    expect(
      count(
        "SELECT count(*) c FROM audit_event WHERE action = 'suppression.add' AND outcome = 'success'",
      ),
    ).toBe(1);
    const eligibility = async () =>
      (await send(reader, "GET", `/contacts/${pat}/eligibility`)).json();
    expect(await eligibility()).toMatchObject({ suppressed: true, scope: "contact" });

    await importContacts(csv("contacts.csv"));
    expect((await eligibility()).suppressed).toBe(true);

    const id = added.json().id;
    expect(
      (await send(operator, "POST", `/suppressions/${id}/lift`, { reason: "mistake" })).statusCode,
    ).toBe(403);
    const lifted = await send(admin, "POST", `/suppressions/${id}/lift`, {
      reason: "Recorded in error",
    });
    expect(lifted.statusCode).toBe(201);
    expect((await eligibility()).suppressed).toBe(false);
    const history = (await send(reader, "GET", `/suppressions?contactId=${pat}`)).json().items;
    expect(history.map((h: { action: string }) => h.action)).toEqual(["lift", "add"]);
    // A lifted record cannot be lifted again.
    expect(
      (await send(admin, "POST", `/suppressions/${id}/lift`, { reason: "again" })).statusCode,
    ).toBe(409);
  });

  it("an account suppression covers every contact there, including ones added later", async () => {
    const account = (
      fx.db.raw
        .prepare("SELECT account_id FROM account_domain WHERE domain = 'riverbend-health.example'")
        .get() as {
        account_id: string;
      }
    ).account_id;
    await send(operator, "POST", "/suppressions", {
      scope: "account",
      accountId: account,
      reason: "Account asked",
    });
    await importContacts(csv("contacts.csv"));
    const casey = contactId("casey.datalead@riverbend-health.example");
    expect((await send(reader, "GET", `/contacts/${casey}/eligibility`)).json()).toMatchObject({
      suppressed: true,
      scope: "account",
    });
  });
});

describe("relationship end and erasure", () => {
  it("ends a relationship with a date and reason and keeps it as history", async () => {
    await importContacts(csv("contacts.csv"));
    const alex = contactId("alex.interop@northvale-hie.example");
    const rel = (
      fx.db.raw
        .prepare("SELECT id FROM account_contact_relationship WHERE contact_id = ?")
        .get(alex) as {
        id: string;
      }
    ).id;
    const ended = await send(operator, "POST", `/relationships/${rel}/end`, {
      endedAt: new Date().toISOString().slice(0, 10),
      reason: "Left the organisation",
    });
    expect(ended.statusCode).toBe(200);
    expect(
      count("SELECT count(*) c FROM account_contact_relationship WHERE contact_id = ?", alex),
    ).toBe(1);
    expect(
      (
        await send(operator, "POST", `/relationships/${rel}/end`, {
          endedAt: "2026-12-01",
          reason: "again",
        })
      ).statusCode,
    ).toBe(409);
  });

  it("erases personal details, keeps a marker that blocks re-import, and audits without the details", async () => {
    await importContacts(csv("contacts.csv"));
    const alex = contactId("alex.interop@northvale-hie.example");
    expect(
      (await send(operator, "DELETE", `/contacts/${alex}`, { reason: "Erasure request" }))
        .statusCode,
    ).toBe(403);
    const erased = await send(admin, "DELETE", `/contacts/${alex}`, { reason: "Erasure request" });
    expect(erased.statusCode).toBe(204);
    const row = fx.db.raw
      .prepare("SELECT full_name, business_email, profile_url, erased_at FROM contact WHERE id = ?")
      .get(alex) as Record<string, string | null>;
    expect(row).toMatchObject({ full_name: null, business_email: null, profile_url: null });
    expect(row.erased_at).not.toBeNull();
    const audit = fx.db.raw
      .prepare(
        "SELECT before_summary, after_summary FROM audit_event WHERE action = 'contact.erase'",
      )
      .get() as Record<string, string | null>;
    expect(JSON.stringify(audit)).not.toContain("alex");
    expect((await send(reader, "GET", `/contacts/${alex}/eligibility`)).json()).toMatchObject({
      suppressed: true,
      scope: "erased",
    });
    const again = (await importContacts(csv("contacts.csv"))).json();
    expect(again.rows[0]).toMatchObject({ outcome: "rejected", reasonCodes: ["erased_contact"] });
  });
});
