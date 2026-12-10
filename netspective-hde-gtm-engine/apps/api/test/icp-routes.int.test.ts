import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ICP_DEFINITIONS } from "@gtm/domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildIdentityFixture, type IdentityFixture } from "../test-support/identity-fixture.js";

// Feature 002 convergence (tasks T092 to T095, T098): ICP assessment routes and history, the fit event,
// the exclusion override as versions, ICP definition versions with explicit activation, the advisory AI
// suggestion and the account list's fit and eligibility. Synthetic data only.
const FIXTURES = join(import.meta.dirname, "../../../tests/fixtures/synthetic-orgs");

let fx: IdentityFixture;
let operator: string;
let admin: string;
let reader: string;
let n = 0;
const send = (token: string, method: "GET" | "POST" | "PUT", url: string, payload?: unknown) =>
  fx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: {
      authorization: `Bearer ${token}`,
      "idempotency-key": `icp-routes-${++n}-padding`,
      ...(payload !== undefined
        ? { "content-type": typeof payload === "string" ? "text/csv" : "application/json" }
        : {}),
    },
    ...(payload !== undefined
      ? { payload: typeof payload === "string" ? payload : JSON.stringify(payload) }
      : {}),
  });
const accountId = (domain: string) =>
  (
    fx.db.raw.prepare("SELECT account_id FROM account_domain WHERE domain = ?").get(domain) as {
      account_id: string;
    }
  ).account_id;
const evidence = (account: string, topic: string, status = "observed") =>
  send(operator, "POST", "/evidence", {
    accountId: account,
    topic,
    what: "Synthetic observation",
    whereRef: "https://evidence.example/x",
    observedAt: "2026-11-01T10:00:00.000Z",
    status,
  });

beforeEach(async () => {
  fx = await buildIdentityFixture();
  operator = (await fx.makeUser("operator@example.org", ["gtm_operator"])).token;
  admin = (await fx.makeUser("admin@example.org", ["administrator"])).token;
  reader = (await fx.makeUser("reader@example.org", ["read_only_executive"])).token;
  const orgs = await send(
    operator,
    "POST",
    "/accounts/import",
    readFileSync(join(FIXTURES, "organisations.csv"), "utf8"),
  );
  expect(orgs.statusCode).toBe(201);
});
afterEach(async () => {
  await fx.app.close();
});

describe("ICP fit assessments", () => {
  it("assesses by rule, shows met and unmet criteria with the version, keeps history and announces it", async () => {
    const north = accountId("northvale-hie.example");
    await evidence(north, "sender_onboarding_friction");
    const first = await send(operator, "POST", "/icp-fit-assessments", {
      accountId: north,
      icp: "icp1",
    });
    expect(first.statusCode).toBe(201);
    const a = first.json().items[0];
    expect(a).toMatchObject({
      icp: "icp1",
      status: "strong",
      definitionVersion: 1,
      aiSuggestion: null,
    });
    expect(a.met.length).toBeGreaterThan(0);
    expect(a.met[0]).toHaveProperty("label");
    expect(a).not.toHaveProperty("intent");
    await send(operator, "POST", "/icp-fit-assessments", { accountId: north, icp: "icp1" });
    const history = (
      await send(reader, "GET", `/icp-fit-assessments?accountId=${north}&icp=icp1`)
    ).json().items;
    expect(history).toHaveLength(2);
    expect(history[1].id).toBe(a.id);
    expect(
      (
        fx.db.raw
          .prepare(
            "SELECT count(*) c FROM outbox_event WHERE type = 'icp.fit_assessed' AND payload LIKE ?",
          )
          .get(`%${north}%`) as { c: number }
      ).c,
    ).toBe(2);
    expect(
      (await send(reader, "POST", "/icp-fit-assessments", { accountId: north })).statusCode,
    ).toBe(403);
  });

  it("assesses helixbio excluded and keeps it out of the priority pipeline", async () => {
    const helix = accountId("helixbio.example");
    const res = (await send(operator, "POST", "/icp-fit-assessments", { accountId: helix })).json();
    expect(res.items.map((i: { status: string }) => i.status)).toEqual(["excluded", "excluded"]);
    const list = (await send(reader, "GET", "/accounts?eligible=true")).json().items;
    expect(list.map((x: { id: string }) => x.id)).not.toContain(helix);
  });

  it("shows a stored AI suggestion beside the rule result, labelled advisory, without changing it", async () => {
    const summit = accountId("summitcare-health.example");
    const a = (
      await send(operator, "POST", "/icp-fit-assessments", { accountId: summit, icp: "icp2" })
    ).json().items[0];
    fx.db.raw
      .prepare(
        `INSERT INTO icp_fit_ai_suggestion (id, assessment_id, suggested_status, rationale, evidence_ids,
           confidence_band, model, prompt_version, review_status, created_at)
         VALUES ('s1', ?, 'strong', 'Synthetic rationale', '[]', 'low', 'fake', 'v1', 'unreviewed', '2026-12-01')`,
      )
      .run(a.id);
    const read = (await send(reader, "GET", `/icp-fit-assessments/${a.id}`)).json();
    expect(read.status).toBe(a.status);
    expect(read.aiSuggestion).toEqual({
      label: "AI-generated, advisory",
      suggestedStatus: "strong",
      rationale: "Synthetic rationale",
    });
  });
});

describe("exclusion override", () => {
  it("only an administrator grants and revokes, each as a new version, and eligibility follows", async () => {
    const helix = accountId("helixbio.example");
    await send(operator, "POST", "/icp-fit-assessments", { accountId: helix });
    const body = { action: "grant", rationale: "Approved exception for a partnership" };
    expect(
      (await send(operator, "PUT", `/accounts/${helix}/exclusion-override`, body)).statusCode,
    ).toBe(403);
    const granted = await send(admin, "PUT", `/accounts/${helix}/exclusion-override`, body);
    expect(granted.statusCode).toBe(200);
    expect(granted.json()).toMatchObject({ action: "grant" });
    let detail = (await send(reader, "GET", `/accounts/${helix}`)).json();
    expect(detail.priorityEligible).toBe(true);
    expect(detail.fit.icp1).toBe("excluded");
    const revoked = await send(admin, "PUT", `/accounts/${helix}/exclusion-override`, {
      action: "revoke",
      rationale: "Partnership ended this quarter",
    });
    expect(revoked.statusCode).toBe(200);
    detail = (await send(reader, "GET", `/accounts/${helix}`)).json();
    expect(detail.priorityEligible).toBe(false);
    expect(
      (
        fx.db.raw
          .prepare("SELECT count(*) c FROM exclusion_override WHERE account_id = ?")
          .get(helix) as {
          c: number;
        }
      ).c,
    ).toBe(2);
  });

  it("refuses an override on an organisation that is not excluded, and a short rationale", async () => {
    const north = accountId("northvale-hie.example");
    expect(
      (
        await send(admin, "PUT", `/accounts/${north}/exclusion-override`, {
          action: "grant",
          rationale: "No reason here at all",
        })
      ).statusCode,
    ).toBe(409);
    const helix = accountId("helixbio.example");
    expect(
      (
        await send(admin, "PUT", `/accounts/${helix}/exclusion-override`, {
          action: "grant",
          rationale: "short",
        })
      ).statusCode,
    ).toBe(400);
  });
});

describe("ICP definitions", () => {
  it("an edit is a new draft; activation is separate; earlier assessments keep their version", async () => {
    const north = accountId("northvale-hie.example");
    await evidence(north, "sender_onboarding_friction");
    const before = (
      await send(operator, "POST", "/icp-fit-assessments", { accountId: north, icp: "icp1" })
    ).json().items[0];

    const rules = { ...DEFAULT_ICP_DEFINITIONS.icp1 };
    expect((await send(operator, "POST", "/icps", { icp: "icp1", rules })).statusCode).toBe(403);
    const draft = await send(admin, "POST", "/icps", { icp: "icp1", rules });
    expect(draft.statusCode).toBe(201);
    expect(draft.json()).toMatchObject({ state: "draft", version: 2, statusLabel: "hypothesis" });
    const activated = await send(admin, "POST", `/icps/${draft.json().id}/activate`);
    expect(activated.statusCode).toBe(200);
    expect(activated.json().state).toBe("active");
    expect((await send(admin, "POST", `/icps/${draft.json().id}/activate`)).statusCode).toBe(409);

    const versions = (await send(reader, "GET", "/icps?icp=icp1")).json().items;
    expect(versions.map((v: { version: number; state: string }) => [v.version, v.state])).toEqual([
      [2, "active"],
      [1, "retired"],
    ]);
    const old = (await send(reader, "GET", `/icp-fit-assessments/${before.id}`)).json();
    expect(old.definitionVersion).toBe(1);
    const next = (
      await send(operator, "POST", "/icp-fit-assessments", { accountId: north, icp: "icp1" })
    ).json().items[0];
    expect(next.definitionVersion).toBe(2);
  });

  it("refuses a definition that cannot be evaluated", async () => {
    const res = await send(admin, "POST", "/icps", {
      icp: "icp2",
      rules: { ...DEFAULT_ICP_DEFINITIONS.icp2, criteria: [] },
    });
    expect(res.statusCode).toBe(422);
  });
});
