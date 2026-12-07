import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { writeOutbox } from "../src/platform/events/outbox.js";
import { buildIdentityFixture, type IdentityFixture } from "../test-support/identity-fixture.js";
import { makePlayer, type FixtureStep } from "../test-support/pipeline-play.js";

// Feature 012 task T057 (quickstart V38, V39; SC-006): Scenarios A and B over HTTP on synthetic data, through the real
// stack. The owning records and their events come from the fixed script; the pipeline, the experiment and the
// analytics then answer over the API. Nothing is sent, booked or changed in qualification by any pipeline action.
let fx: IdentityFixture;
afterEach(async () => {
  await fx.app.close();
});
let n = 0;
const call = (token: string, method: "GET" | "POST", url: string, payload?: unknown) =>
  fx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: {
      authorization: `Bearer ${token}`,
      "idempotency-key": `pipeline-scenario-${++n}-key`,
    },
    payload: payload as object | undefined,
  });
const core = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../../../tests/fixtures/analytics/events-core.json"),
    "utf8",
  ),
) as { steps: FixtureStep[] };
const count = (table: string) =>
  (fx.db.raw.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

async function setup() {
  fx = await buildIdentityFixture();
  const users = {
    operator: (await fx.makeUser("operator@example.org", ["gtm_operator"])).token,
    lead: (await fx.makeUser("lead@example.org", ["sales_service_lead"])).token,
    reader: (await fx.makeUser("reader@example.org", ["read_only_executive"])).token,
    admin: (await fx.makeUser("admin@example.org", ["administrator"])).token,
  };
  const start = fx.clock.now;
  const day = (d: number) => new Date(start.getTime() + d * 86_400_000);
  const people = new Map<string, { accountId: string; contactId: string }>();
  const player = makePlayer({
    db: fx.db,
    now: () => fx.clock.now,
    day,
    advanceToDay: (d) => {
      const delta = day(d).getTime() - fx.clock.now.getTime();
      if (delta > 0) fx.clock.now = new Date(fx.clock.now.getTime() + delta);
    },
    emit: (type, payload, at = fx.clock.now) =>
      fx.db.transaction((tx) =>
        writeOutbox(
          tx,
          {
            type,
            actor: { id: null, type: "system" },
            correlation_id: null,
            causation_id: null,
            idempotency_key: null,
            provenance: { source: "scenario" },
            payload,
          },
          () => at,
        ),
      ),
    person: (key) => {
      let p = people.get(key);
      if (!p) {
        const at = fx.clock.now.toISOString();
        const accountId = `acc-${key}`;
        fx.db.raw
          .prepare(
            "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES (?,?,?,?,?)",
          )
          .run(accountId, `Synthetic ${key}`, `synthetic ${key}`, at, at);
        p = { accountId, contactId: `c-${key}` };
        people.set(key, p);
      }
      return p;
    },
  });
  // Scenario A and B only, through the events of the owning features.
  player.play(core.steps.filter((s) => ["northvale-hie", "riverbend-health"].includes(s.account)));
  fx.pipeline.watcher.run();
  fx.pipeline.ingest.run();
  return { users, day, a: "acc-northvale-hie", b: "acc-riverbend-health" };
}
const period = (day: (d: number) => Date) =>
  `from=${day(0).toISOString().slice(0, 10)}&to=${day(40).toISOString().slice(0, 10)}`;

describe("Scenario A and B over HTTP", () => {
  it("V38: A reaches session held, then qualified (the SQL rule met), then scoping; B reaches session held and is deferred by a person", async () => {
    const { users, a, b } = await setup();
    const list = await call(users.reader, "GET", "/opportunities");
    expect(list.statusCode).toBe(200);
    const byAccount = Object.fromEntries(
      (list.json().items as { accountId: string; id: string; stage: string }[]).map((o) => [
        o.accountId,
        o,
      ]),
    );
    expect(byAccount[a]?.stage).toBe("scoping");
    const detailA = (await call(users.reader, "GET", `/opportunities/${byAccount[a]!.id}`)).json();
    const stagesA = (detailA.history as { toStage: string; mode: string }[]).map((h) => h.toStage);
    expect(stagesA.indexOf("session_held")).toBeGreaterThan(-1);
    expect(stagesA.indexOf("qualified")).toBeGreaterThan(stagesA.indexOf("session_held"));
    expect(stagesA.indexOf("scoping")).toBeGreaterThan(stagesA.indexOf("qualified"));
    expect(
      detailA.history.every((h: { mode: string; actorType: string }) => h.actorType === "system"),
    ).toBe(true);
    // The qualification events behind it are on the opportunity.
    expect((detailA.qualificationEvents as { item: string }[]).map((e) => e.item)).toEqual(
      expect.arrayContaining(["economic_buyer", "funding_path", "scoping_call"]),
    );

    // B: held but not qualified (the SQL rule is not met).
    expect(["session_held", "problem_validated"]).toContain(byAccount[b]?.stage);
    const noQualify = await call(
      users.operator,
      "POST",
      `/opportunities/${byAccount[b]!.id}/stage`,
      { to: "qualified", reasonCode: "progress" },
    );
    expect(noQualify.statusCode).toBe(422);
    expect(noQualify.json().codes).toEqual(["sql_not_met"]);
    const before = {
      messages: count("message"),
      bookings: count("offer_session_booking"),
      versions: count("qualification_fact_version"),
    };
    const deferred = await call(users.lead, "POST", `/opportunities/${byAccount[b]!.id}/stage`, {
      to: "deferred",
      reasonCode: "no_economic_buyer",
      outcome: { offerKey: "offer-6", revisitOn: "2027-02-01" },
    });
    expect(deferred.statusCode, deferred.body).toBe(200);
    expect(deferred.json()).toMatchObject({ stage: "deferred", state: "closed" });
    expect(deferred.json().outcomes[0]).toMatchObject({
      result: "deferred",
      reasonCode: "no_economic_buyer",
      revisitOn: "2027-02-01",
    });
    // Nothing was sent, booked or changed in qualification by any pipeline action.
    expect({
      messages: count("message"),
      bookings: count("offer_session_booking"),
      versions: count("qualification_fact_version"),
    }).toEqual(before);
  });

  it("the funnels and the pipeline KPIs reconcile with the recount of the owning records", async () => {
    const { users, day } = await setup();
    const run = await call(users.reader, "POST", "/analytics/refresh", {});
    expect(run.statusCode).toBe(200);
    const funnels = (await call(users.reader, "GET", `/analytics/offers?${period(day)}`)).json()
      .funnels as Record<string, { key: string; value: number; recordIds: string[] }[]>;
    const value = (funnel: string, step: string) =>
      funnels[funnel]!.find((s) => s.key === `${funnel}.${step}`)!.value;
    const held = (offer: string) =>
      (
        fx.db.raw
          .prepare(
            "SELECT count(DISTINCT w.account_id) n FROM workshop_state_history s JOIN workshop w ON w.id = s.workshop_id WHERE w.offer_id = ? AND s.to_state = 'held'",
          )
          .get(offer) as { n: number }
      ).n;
    expect(value("offer1", "held")).toBe(held("offer-1"));
    expect(value("offer6", "held")).toBe(held("offer-6"));
    expect(value("offer1", "held")).toBe(1);
    expect(value("offer6", "held")).toBe(1);
    expect(value("offer1", "scoping")).toBe(1);
    expect(value("offer1", "economic_buyer")).toBe(1);
    expect(value("offer6", "sql_met")).toBe(0);
    const pipeline = (
      await call(users.reader, "GET", `/analytics/qualification?${period(day)}`)
    ).json().groups.pipeline as { key: string; value: number }[];
    expect(pipeline.find((f) => f.key === "pipeline.open.scoping")!.value).toBe(1);
  });

  it("the Offer 1 experiment with the Scenario A cohort shows its evaluation and refuses pass until every criterion is met", async () => {
    const { users, a, day } = await setup();
    const SEED = "experiment-offer1-two-week-validation";
    expect(
      (
        await call(users.operator, "POST", `/experiments/${SEED}/start`, {
          startedOn: day(0).toISOString().slice(0, 10),
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await call(users.operator, "POST", `/experiments/${SEED}/cohort`, {
          add: [{ accountId: a }],
        })
      ).statusCode,
    ).toBe(200);
    const detail = (await call(users.reader, "GET", `/experiments/${SEED}`)).json();
    const criteria = Object.fromEntries(
      (detail.evaluation.criteria as { key: string; state: string; count: number }[]).map((c) => [
        c.key,
        c,
      ]),
    );
    expect(criteria["sessions_held"]).toMatchObject({ state: "not_met", count: 1 });
    expect(criteria["funding_path"]).toMatchObject({ state: "met", count: 1 });
    const pass = await call(users.lead, "POST", `/experiments/${SEED}/decisions`, {
      decision: "pass",
      rationale: "The lead wants to pass this.",
    });
    expect(pass.statusCode).toBe(422);
    expect(pass.json().codes).toEqual(["pass_bar_not_met"]);
    expect(count("experiment_decision")).toBe(0);
    expect(count("message")).toBe(0);
  });

  it("V39: a read-only executive reads the pipeline, experiments and analytics, and every write is refused (403) and audited", async () => {
    const { users, a, day } = await setup();
    for (const url of [
      "/opportunities",
      "/experiments",
      `/analytics/kpis?${period(day)}`,
      `/analytics/offers?${period(day)}`,
      "/analytics/targets",
      "/analytics/reports",
    ]) {
      const r = await call(users.reader, "GET", url);
      expect(r.statusCode, url).toBe(200);
    }
    const opp = (await call(users.reader, "GET", "/opportunities")).json().items[0] as {
      id: string;
    };
    const SEED = "experiment-offer1-two-week-validation";
    const writes: [string, string, unknown][] = [
      ["POST", "/opportunities", { accountId: a, reasonCode: "other" }],
      ["POST", `/opportunities/${opp.id}/stage`, { to: "lost", reasonCode: "timing" }],
      [
        "POST",
        `/opportunities/${opp.id}/outcomes`,
        { correctsId: "x", correctionReason: "A reason here." },
      ],
      [
        "POST",
        `/opportunities/${opp.id}/feedback`,
        { subjectKind: "offer", subjectId: "o", source: "internal_observation", summary: "x" },
      ],
      [
        "POST",
        `/opportunities/${opp.id}/value`,
        { amountMinor: 1, currency: "USD", evidence: { kind: "buyer_statement", id: "s" } },
      ],
      [
        "POST",
        "/experiments",
        { key: "abc-def", name: "N", hypothesis: "H", design: {}, passBar: [] },
      ],
      ["POST", `/experiments/${SEED}/start`, { startedOn: "2026-12-01" }],
      ["POST", `/experiments/${SEED}/revisions`, { endsOn: "2027-01-01" }],
      ["POST", `/experiments/${SEED}/cohort`, { add: [] }],
      [
        "POST",
        `/experiments/${SEED}/observations`,
        { kind: "note", text: "x", observedOn: "2026-12-01" },
      ],
      [
        "POST",
        `/experiments/${SEED}/decisions`,
        { decision: "fail", rationale: "A rationale here." },
      ],
      [
        "POST",
        "/analytics/targets/offer1.booked_to_held",
        { value: 1, status: "measured", source: "x" },
      ],
      ["POST", "/crm/pushes/none/retry", {}],
    ];
    for (const [method, url, body] of writes) {
      const denied = (
        fx.db.raw.prepare("SELECT count(*) n FROM audit_event WHERE outcome = 'denied'").get() as {
          n: number;
        }
      ).n;
      const r = await call(users.reader, method as "POST", url, body);
      expect(r.statusCode, `${method} ${url}`).toBe(403);
      expect(
        (
          fx.db.raw
            .prepare("SELECT count(*) n FROM audit_event WHERE outcome = 'denied'")
            .get() as { n: number }
        ).n,
        url,
      ).toBe(denied + 1);
    }
  });

  it("with CRM_PROVIDER=none nothing leaves the process and nothing is queued", async () => {
    const { users } = await setup();
    const opp = (await call(users.reader, "GET", "/opportunities")).json().items[0] as {
      id: string;
    };
    await call(users.operator, "POST", `/opportunities/${opp.id}/stage`, {
      to: "lost",
      reasonCode: "timing",
    });
    expect(fx.pipeline.crm).toBeNull();
    expect(count("crm_push")).toBe(0);
    expect(count("crm_link")).toBe(0);
  });
});
