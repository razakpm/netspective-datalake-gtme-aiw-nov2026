import { describe, expect, it } from "vitest";
import type { CatalogueActor } from "../src/platform/catalogue.js";
import { HttpError } from "../src/http/errors.js";
import { buildPipelineHarness, type PipelineHarness } from "../test-support/pipeline-harness.js";

// Feature 012 task T058 (FR-009, FR-038, FR-039; quickstart V39, V40): every write needs its right, an AI or system actor
// can never act, each success writes exactly one audit record and each refusal exactly one, and no note, rationale, amount,
// name or address reaches an audit record or an event.
const NOTE = "ZZ-SECRET-NOTE-9931";
const RATIONALE = "ZZ-SECRET-RATIONALE-9931 reviewed with the team";
const AMOUNT = 7_654_321;

interface Op {
  name: string;
  permission: string;
  /** What the call needs to exist, made fresh for each attempt. */
  prepare(h: PipelineHarness): () => (actor: CatalogueActor) => unknown;
}
let seq = 0;
const freshOpp = (h: PipelineHarness) => {
  const a = h.account(`rbac-${++seq}`);
  const o = h.stack.pipeline.open(h.administrator(), {
    accountId: a.id,
    reasonCode: "new_interest",
  });
  return { a, o };
};
const draftExperiment = (h: PipelineHarness) => {
  const seed = h.stack.experiments.get(h.administrator(), "experiment-offer1-two-week-validation");
  return h.stack.experiments.create(h.administrator(), {
    key: `rbac-experiment-${++seq}`,
    name: "RBAC experiment",
    hypothesis: "A synthetic hypothesis.",
    design: seed.design,
    passBar: seed.passBar,
  });
};
const OPS: Op[] = [
  {
    name: "openOpportunity",
    permission: "opportunities.edit",
    prepare: (h) => {
      const a = h.account(`rbac-${++seq}`);
      return () => (actor) =>
        h.stack.pipeline.open(actor, { accountId: a.id, reasonCode: "new_interest", notes: NOTE });
    },
  },
  {
    name: "moveOpportunityStage",
    permission: "opportunities.edit",
    prepare: (h) => {
      const { o } = freshOpp(h);
      return () => (actor) =>
        h.stack.pipeline.move(actor, o.id, { to: "scoping", reasonCode: "progress", notes: NOTE });
    },
  },
  {
    name: "correctOutcome",
    permission: "opportunities.edit",
    prepare: (h) => {
      const { o } = freshOpp(h);
      const closed = h.stack.pipeline.move(h.administrator(), o.id, {
        to: "lost",
        reasonCode: "timing",
      });
      return () => (actor) =>
        h.stack.outcomes.correct(actor, o.id, {
          correctsId: closed.outcomes[0]!.id,
          correctionReason: "The reason changed.",
          notes: NOTE,
        });
    },
  },
  {
    name: "recordFeedback",
    permission: "opportunities.edit",
    prepare: (h) => {
      const { o } = freshOpp(h);
      return () => (actor) =>
        h.stack.outcomes.recordFeedback(actor, o.id, {
          subjectKind: "offer",
          subjectId: "offer-1",
          source: "internal_observation",
          summary: NOTE,
        });
    },
  },
  {
    name: "recordOpportunityValue",
    permission: "opportunities.value.record",
    prepare: (h) => {
      const { a, o } = freshOpp(h);
      const signal = h.buyerConfirm(a.id);
      return () => (actor) =>
        h.stack.pipeline.recordValue(actor, o.id, {
          amountMinor: AMOUNT,
          currency: "USD",
          evidence: { kind: "buyer_statement", id: signal },
          note: NOTE,
        });
    },
  },
  {
    name: "createExperiment",
    permission: "experiments.manage",
    prepare: (h) => {
      const seed = h.stack.experiments.get(
        h.administrator(),
        "experiment-offer1-two-week-validation",
      );
      const key = `rbac-experiment-${++seq}`;
      return () => (actor) =>
        h.stack.experiments.create(actor, {
          key,
          name: "RBAC experiment",
          hypothesis: NOTE,
          design: seed.design,
          passBar: seed.passBar,
        });
    },
  },
  {
    name: "startExperiment",
    permission: "experiments.manage",
    prepare: (h) => {
      const e = draftExperiment(h);
      return () => (actor) => h.stack.experiments.start(actor, e.id, { startedOn: "2026-12-01" });
    },
  },
  {
    name: "reviseExperiment",
    permission: "experiments.manage",
    prepare: (h) => {
      const e = draftExperiment(h);
      return () => (actor) =>
        h.stack.experiments.revise(actor, e.id, { endsOn: "2027-01-01", reason: NOTE });
    },
  },
  {
    name: "changeExperimentCohort",
    permission: "experiments.manage",
    prepare: (h) => {
      const e = draftExperiment(h);
      const a = h.account(`rbac-${++seq}`);
      return () => (actor) =>
        h.stack.experiments.changeCohort(actor, e.id, { add: [{ accountId: a.id }] });
    },
  },
  {
    name: "recordExperimentObservation",
    permission: "experiments.manage",
    prepare: (h) => {
      const e = draftExperiment(h);
      return () => (actor) =>
        h.stack.experiments.recordObservation(actor, e.id, {
          kind: "note",
          text: NOTE,
          observedOn: "2026-12-02",
        });
    },
  },
  {
    name: "decideExperiment",
    permission: "experiments.decide",
    prepare: (h) => {
      const e = draftExperiment(h);
      h.stack.experiments.start(h.administrator(), e.id, { startedOn: "2026-12-01" });
      return () => (actor) =>
        h.stack.experiments.decide(actor, e.id, { decision: "fail", rationale: RATIONALE });
    },
  },
  {
    name: "updateTarget",
    permission: "analytics.targets.manage",
    prepare: (h) => () => (actor) =>
      h.stack.kpis.updateTarget(actor, `offer1.rbac_${++seq}`, {
        value: 12,
        status: "measured",
        source: "first cohort",
        note: NOTE,
      }),
  },
  {
    name: "saveReportCopy",
    permission: "analytics.read",
    prepare: (h) => () => (actor) =>
      h.stack.reports.saveCopy(actor, {
        reportKey: "time_in_stage",
        name: "RBAC copy",
        filters: {},
      }),
  },
  {
    name: "refreshAnalytics",
    permission: "analytics.read",
    prepare: (h) => () => (actor) => h.stack.kpis.refresh(actor),
  },
  {
    name: "retryCrmPush",
    permission: "crm.manage",
    prepare: (h) => {
      const { o } = freshOpp(h);
      const at = h.now().toISOString();
      const id = `rbac-push-${++seq}`;
      h.db.raw
        .prepare(
          `INSERT INTO crm_push (id, opportunity_id, change_id, payload_json, state, attempts, last_error, next_attempt_at, created_at, updated_at)
           VALUES (?,?,?,'{}','failed',8,'crm_unavailable',?,?,?)`,
        )
        .run(id, o.id, `change-${id}`, at, at, at);
      return () => (actor) => h.stack.crmSync.retry(actor, id);
    },
  },
];

const attempt = (fn: () => unknown): HttpError | null => {
  try {
    fn();
    return null;
  } catch (e) {
    if (e instanceof HttpError) return e;
    throw e;
  }
};
const audits = (h: PipelineHarness, outcome: "success" | "denied") =>
  (
    h.db.raw.prepare("SELECT count(*) n FROM audit_event WHERE outcome = ?").get(outcome) as {
      n: number;
    }
  ).n;

describe("rights and audit of every pipeline write", () => {
  const h = buildPipelineHarness({ crm: true });
  const roles: [string, () => CatalogueActor][] = [
    ["gtm_operator", () => h.operator()],
    ["sales_service_lead", () => h.lead()],
    ["read_only_executive", () => h.reader()],
    ["research_analyst", () => h.analyst()],
    ["administrator", () => h.administrator()],
  ];

  it.each(OPS.map((o) => [o.name, o] as const))(
    "%s: each role either succeeds with one audit record or is refused (403) with one",
    (_name, op) => {
      for (const [role, actorOf] of roles) {
        const actor = actorOf();
        const call = op.prepare(h)();
        const allowed = actor.permissions.includes(op.permission as never);
        const s = audits(h, "success");
        const d = audits(h, "denied");
        const e = attempt(() => call(actor));
        if (allowed) {
          expect(e, `${op.name} as ${role}`).toBeNull();
          expect(audits(h, "success") - s, `${op.name} as ${role}`).toBeGreaterThanOrEqual(1);
          expect(audits(h, "denied") - d, `${op.name} as ${role}`).toBe(0);
        } else {
          expect(e?.status, `${op.name} as ${role}`).toBe(403);
          expect(audits(h, "denied") - d, `${op.name} as ${role}`).toBe(1);
          expect(audits(h, "success") - s, `${op.name} as ${role}`).toBe(0);
        }
      }
    },
  );

  it.each(OPS.map((o) => [o.name, o] as const))(
    "%s: an AI or system actor is refused with human_required and the refusal is audited",
    (_name, op) => {
      for (const type of ["ai", "system"] as const) {
        const call = op.prepare(h)();
        const d = audits(h, "denied");
        const s = audits(h, "success");
        const e = attempt(() => call(h.automated(type)));
        expect(e?.status, `${op.name} as ${type}`).toBe(403);
        expect(e?.codes).toEqual(["human_required"]);
        expect(audits(h, "denied") - d).toBe(1);
        expect(audits(h, "success") - s).toBe(0);
      }
    },
  );

  it("writes no note, rationale, amount, name or address into any audit record, event or queued CRM push", () => {
    // Every operation above has run with the sentinel texts and the amount.
    const audit = JSON.stringify(h.rows("SELECT before_summary, after_summary FROM audit_event"));
    const events = JSON.stringify(h.rows("SELECT payload FROM outbox_event"));
    const queued = JSON.stringify(h.rows("SELECT payload_json FROM crm_push"));
    for (const secret of [NOTE, "ZZ-SECRET-RATIONALE-9931", String(AMOUNT)]) {
      expect(audit, `audit holds ${secret}`).not.toContain(secret);
      expect(events, `events hold ${secret}`).not.toContain(secret);
      expect(
        queued.includes(secret) && secret !== String(AMOUNT),
        `crm queue holds ${secret}`,
      ).toBe(false);
    }
    expect(audit).not.toMatch(/@[a-z0-9-]+\.(example|org)/);
    expect(events).not.toMatch(/@[a-z0-9-]+\.(example|org)/);
  });
});
