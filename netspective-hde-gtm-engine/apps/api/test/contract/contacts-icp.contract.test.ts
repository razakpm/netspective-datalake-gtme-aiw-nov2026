import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ICP_DEFINITIONS } from "@gtm/domain";
import type { LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Contract } from "../../test-support/openapi-contract.js";
import { buildIdentityFixture, type IdentityFixture } from "../../test-support/identity-fixture.js";

// Feature 002 convergence (task T100): real responses of the contact, suppression and ICP routes are
// validated against specs/002-accounts-contacts-icp/contracts/*.openapi.yaml. Synthetic data only.
const contacts = new Contract("contacts.openapi.yaml", "002-accounts-contacts-icp");
const suppressions = new Contract("suppressions.openapi.yaml", "002-accounts-contacts-icp");
const icp = new Contract("icp.openapi.yaml", "002-accounts-contacts-icp");
const FIXTURES = join(import.meta.dirname, "../../../../tests/fixtures/synthetic-orgs");
const csv = (name: string) => readFileSync(join(FIXTURES, name), "utf8");

let fx: IdentityFixture;
let operator: string;
let admin: string;
let n = 0;
beforeEach(async () => {
  fx = await buildIdentityFixture();
  operator = (await fx.makeUser("operator@example.org", ["gtm_operator"])).token;
  admin = (await fx.makeUser("admin@example.org", ["administrator"])).token;
  expect(
    (await call(operator, "POST", "/accounts/import", csv("organisations.csv"))).statusCode,
  ).toBe(201);
});
afterEach(async () => {
  await fx.app.close();
});

const call = (
  token: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  payload?: unknown,
) =>
  fx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: {
      authorization: `Bearer ${token}`,
      "idempotency-key": `contract-002c-${++n}-padding`,
      ...(payload !== undefined
        ? { "content-type": typeof payload === "string" ? "text/csv" : "application/json" }
        : {}),
    },
    ...(payload !== undefined
      ? { payload: typeof payload === "string" ? payload : JSON.stringify(payload) }
      : {}),
  });
const conforms = (c: Contract, path: string, method: string, res: LightMyRequestResponse) =>
  expect(
    c.check(path, method, res.statusCode, String(res.headers["content-type"]), res.json()),
  ).toEqual([]);
const accountId = (domain: string) =>
  (
    fx.db.raw.prepare("SELECT account_id FROM account_domain WHERE domain = ?").get(domain) as {
      account_id: string;
    }
  ).account_id;

describe("contacts and suppressions contracts", () => {
  it("import, list, detail, relationship end and erasure conform", async () => {
    const dry = await call(operator, "POST", "/contacts/import?dry_run=true", csv("contacts.csv"));
    expect(dry.statusCode).toBe(200);
    conforms(contacts, "/contacts/import", "post", dry);
    const run = await call(operator, "POST", "/contacts/import", csv("contacts.csv"));
    expect(run.statusCode).toBe(201);
    conforms(contacts, "/contacts/import", "post", run);
    const bad = await call(operator, "POST", "/contacts/import", "name,title\nA,b\n");
    expect(bad.statusCode).toBe(422);
    conforms(contacts, "/contacts/import", "post", bad);

    const list = await call(operator, "GET", "/contacts");
    conforms(contacts, "/contacts", "get", list);
    expect(list.json().items.length).toBeGreaterThan(0);
    const north = accountId("northvale-hie.example");
    const byAccount = await call(operator, "GET", `/contacts?accountId=${north}&q=interop`);
    conforms(contacts, "/contacts", "get", byAccount);
    const alex = byAccount.json().items[0];
    expect(alex.businessEmail).toBe("alex.interop@northvale-hie.example");

    const detail = await call(operator, "GET", `/contacts/${alex.id}`);
    conforms(contacts, "/contacts/{id}", "get", detail);
    conforms(contacts, "/contacts/{id}", "get", await call(operator, "GET", "/contacts/nope"));

    const ended = await call(operator, "POST", `/relationships/${alex.relationships[0].id}/end`, {
      endedAt: new Date(fx.clock.now.getTime() + 86_400_000).toISOString().slice(0, 10),
      reason: "Left the organisation",
    });
    expect(ended.statusCode).toBe(200);
    conforms(contacts, "/relationships/{id}/end", "post", ended);

    const refused = await call(operator, "DELETE", `/contacts/${alex.id}`, { reason: "Asked" });
    expect(refused.statusCode).toBe(403);
    conforms(contacts, "/contacts/{id}", "delete", refused);
    const erased = await call(admin, "DELETE", `/contacts/${alex.id}`, {
      reason: "Asked to be erased",
    });
    expect(erased.statusCode).toBe(204);
    const after = await call(operator, "GET", `/contacts/${alex.id}`);
    conforms(contacts, "/contacts/{id}", "get", after);
    expect(after.json()).toMatchObject({ erased: true, fullName: null, businessEmail: null });
  });

  it("suppression add, history, lift and eligibility conform", async () => {
    await call(operator, "POST", "/contacts/import", csv("contacts.csv"));
    const pat = (await call(operator, "GET", "/contacts?q=pat.unsubscribed")).json().items[0] as {
      id: string;
    };

    const added = await call(operator, "POST", "/suppressions", {
      scope: "contact",
      contactId: pat.id,
      reason: "Asked not to be contacted",
    });
    expect(added.statusCode).toBe(201);
    conforms(suppressions, "/suppressions", "post", added);
    const missing = await call(operator, "POST", "/suppressions", {
      scope: "account",
      accountId: "nope",
      reason: "Whole account",
    });
    expect(missing.statusCode).toBe(404);
    conforms(suppressions, "/suppressions", "post", missing);

    const eligibility = await call(operator, "GET", `/contacts/${pat.id}/eligibility`);
    conforms(suppressions, "/contacts/{id}/eligibility", "get", eligibility);
    expect(eligibility.json()).toMatchObject({ suppressed: true, scope: "contact" });

    const notAdmin = await call(operator, "POST", `/suppressions/${added.json().id}/lift`, {
      reason: "Changed mind",
    });
    expect(notAdmin.statusCode).toBe(403);
    conforms(suppressions, "/suppressions/{id}/lift", "post", notAdmin);
    const lifted = await call(admin, "POST", `/suppressions/${added.json().id}/lift`, {
      reason: "Confirmed in writing",
    });
    expect(lifted.statusCode).toBe(201);
    conforms(suppressions, "/suppressions/{id}/lift", "post", lifted);

    const history = await call(operator, "GET", `/suppressions?contactId=${pat.id}`);
    conforms(suppressions, "/suppressions", "get", history);
    expect(history.json().items.map((s: { action: string }) => s.action)).toEqual(["lift", "add"]);
  });
});

describe("ICP contracts", () => {
  it("assessments, definitions, activation and the exclusion override conform", async () => {
    const north = accountId("northvale-hie.example");
    const assessed = await call(operator, "POST", "/icp-fit-assessments", { accountId: north });
    expect(assessed.statusCode).toBe(201);
    conforms(icp, "/icp-fit-assessments", "post", assessed);
    conforms(
      icp,
      "/icp-fit-assessments",
      "post",
      await call(operator, "POST", "/icp-fit-assessments", { accountId: "nope" }),
    );
    conforms(
      icp,
      "/icp-fit-assessments",
      "get",
      await call(operator, "GET", `/icp-fit-assessments?accountId=${north}&icp=icp1`),
    );

    conforms(icp, "/icps", "get", await call(operator, "GET", "/icps"));
    const rules = { ...DEFAULT_ICP_DEFINITIONS.icp2 };
    const refused = await call(operator, "POST", "/icps", { icp: "icp2", rules });
    expect(refused.statusCode).toBe(403);
    conforms(icp, "/icps", "post", refused);
    const invalid = await call(admin, "POST", "/icps", {
      icp: "icp2",
      rules: { ...rules, criteria: [] },
    });
    expect(invalid.statusCode).toBe(422);
    conforms(icp, "/icps", "post", invalid);
    const draft = await call(admin, "POST", "/icps", { icp: "icp2", rules });
    expect(draft.statusCode).toBe(201);
    conforms(icp, "/icps", "post", draft);
    const activated = await call(admin, "POST", `/icps/${draft.json().id}/activate`);
    expect(activated.statusCode).toBe(200);
    conforms(icp, "/icps/{id}/activate", "post", activated);
    const again = await call(admin, "POST", `/icps/${draft.json().id}/activate`);
    expect(again.statusCode).toBe(409);
    conforms(icp, "/icps/{id}/activate", "post", again);

    const helix = accountId("helixbio.example");
    const body = { action: "grant", rationale: "Runs a data exchange programme for partners" };
    const notAdmin = await call(operator, "PUT", `/accounts/${helix}/exclusion-override`, body);
    expect(notAdmin.statusCode).toBe(403);
    conforms(icp, "/accounts/{id}/exclusion-override", "put", notAdmin);
    const granted = await call(admin, "PUT", `/accounts/${helix}/exclusion-override`, body);
    expect(granted.statusCode).toBe(200);
    conforms(icp, "/accounts/{id}/exclusion-override", "put", granted);
    const short = await call(admin, "PUT", `/accounts/${helix}/exclusion-override`, {
      action: "revoke",
      rationale: "short",
    });
    expect(short.statusCode).toBe(400);
    conforms(icp, "/accounts/{id}/exclusion-override", "put", short);
  });
});
