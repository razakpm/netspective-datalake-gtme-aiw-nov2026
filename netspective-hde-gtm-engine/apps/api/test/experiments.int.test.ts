import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildPipelineHarness, type PipelineHarness } from "../test-support/pipeline-harness.js";

// Feature 012 task T026 (quickstart V16 to V23): the seeded Offer 1 validation, counted from the owning records.
// Only a person holding the restricted decision right records the decision; "pass" has no override.
const SEED = "experiment-offer1-two-week-validation";
async function problem(fn: () => unknown) {
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return { status: error.status, codes: error.codes ?? [] };
  }
  throw new Error("expected a refusal");
}

/** Start the seeded experiment on the harness start date and add `n` synthetic accounts, held with findings. */
function cohort(
  h: PipelineHarness,
  opts: { held: number; total?: number; findings?: ("confirmed" | "hypothesised" | "none")[] },
) {
  h.stack.experiments.start(h.operator(), SEED, { startedOn: h.day(0).toISOString().slice(0, 10) });
  const members = Array.from({ length: opts.total ?? opts.held }, (_, i) => {
    const a = h.cohortAccount(`cohort-${i + 1}`);
    const held = i < opts.held;
    const workshopId = h.seedSession(a.accountId, a.contactId, {
      day: 4 + i,
      state: held ? "held" : "booked",
      findings: held ? (opts.findings?.[i] ?? "confirmed") : "none",
    });
    return { ...a, workshopId };
  });
  h.stack.experiments.changeCohort(h.operator(), SEED, {
    add: members.map((m) => ({ accountId: m.accountId, contactId: m.contactId })),
  });
  return members;
}
const criterion = (h: PipelineHarness, key: string) =>
  h.stack.experiments.get(h.lead(), SEED).evaluation.criteria.find((c) => c.key === key)!;
const decide = (h: PipelineHarness, body: Record<string, unknown>, who = h.lead()) =>
  h.stack.experiments.decide(who, SEED, { rationale: "The lead reviewed the evidence.", ...body });

describe("the seeded experiment", () => {
  it("V16: is listed with its phases, targets and four criteria labelled hypothesis, and the script placeholder", () => {
    const h = buildPipelineHarness();
    const list = h.stack.experiments.list(h.reader()).items;
    expect(list).toHaveLength(1);
    const e = h.stack.experiments.get(h.reader(), SEED);
    expect(e).toMatchObject({
      key: "offer1-two-week-validation",
      state: "draft",
      startedOn: null,
      endsOn: null,
    });
    expect(e.design.phases.map((p) => [p.key, p.fromDay, p.toDay])).toEqual([
      ["prep", 1, 3],
      ["contact", 3, 10],
      ["evaluate", 10, 14],
    ]);
    expect(e.design.interviewScript.text).toBe("Buyer Review question set — input required");
    expect(e.passBar.map((c) => [c.key, c.threshold, c.status])).toEqual([
      ["sessions_held", 5, "hypothesis"],
      ["delay_and_owner", 3, "hypothesis"],
      ["agree_to_scoping", 2, "hypothesis"],
      ["funding_path", 1, "hypothesis"],
    ]);
    expect(e.evaluation.contactTarget).toEqual({ min: 15, max: 20 });
  });
  it("starts a draft once, setting the window to the start date plus 14 days", async () => {
    const h = buildPipelineHarness();
    const started = h.stack.experiments.start(h.operator(), SEED, { startedOn: "2026-12-01" });
    expect(started).toMatchObject({
      state: "running",
      startedOn: "2026-12-01",
      endsOn: "2026-12-15",
    });
    expect(
      (
        await problem(() =>
          h.stack.experiments.start(h.operator(), SEED, { startedOn: "2026-12-02" }),
        )
      ).codes,
    ).toEqual(["not_draft"]);
  });
});

describe("counting and deciding", () => {
  it("V17: four held sessions is not met (4 of 5) with the record ids, and pass is refused", async () => {
    const h = buildPipelineHarness();
    const m = cohort(h, { held: 4, total: 5 });
    expect(criterion(h, "sessions_held")).toMatchObject({
      state: "not_met",
      count: 4,
      threshold: 5,
      recordIds: m.slice(0, 4).map((x) => x.workshopId),
    });
    expect((await problem(() => decide(h, { decision: "pass" }))).codes).toEqual([
      "pass_bar_not_met",
    ]);
    expect(h.count("experiment_decision")).toBe(0);
  });
  it("V18: five held with two lacking finalised findings makes delay and owner incomplete; pass is refused, inconclusive accepted", async () => {
    const h = buildPipelineHarness();
    cohort(h, { held: 5, findings: ["confirmed", "confirmed", "confirmed", "none", "none"] });
    expect(criterion(h, "sessions_held").state).toBe("met");
    expect(criterion(h, "delay_and_owner")).toMatchObject({ state: "incomplete", count: 3 });
    expect(criterion(h, "delay_and_owner").missing).toHaveLength(2);
    expect((await problem(() => decide(h, { decision: "pass" }))).codes).toEqual([
      "pass_bar_not_met",
    ]);
    expect(decide(h, { decision: "inconclusive" })).toMatchObject({ decision: "inconclusive" });
    expect(h.stack.experiments.get(h.lead(), SEED).state).toBe("decided");
  });
  it("V19: with every criterion met, the Sales and service lead's pass is kept with the counts and publishes experiment.decided", async () => {
    const h = buildPipelineHarness();
    const m = cohort(h, { held: 5 });
    h.seedQualification(m[0]!.accountId, m[0]!.workshopId, m[0]!.contactId, {
      funding: "confirmed",
      scopingDay: 6,
    });
    h.seedQualification(m[1]!.accountId, m[1]!.workshopId, m[1]!.contactId, {
      funding: "none",
      scopingDay: 7,
    });
    for (const x of m.slice(2))
      h.seedQualification(x.accountId, x.workshopId, x.contactId, { funding: "none" });
    const e = h.stack.experiments.get(h.lead(), SEED);
    expect(e.evaluation.criteria.map((c) => [c.key, c.state])).toEqual([
      ["sessions_held", "met"],
      ["delay_and_owner", "met"],
      ["agree_to_scoping", "met"],
      ["funding_path", "met"],
    ]);
    const d = decide(h, { decision: "pass" });
    expect(d).toMatchObject({ decision: "pass", rationale: "The lead reviewed the evidence." });
    expect(d.counts.criteria.every((c) => c.state === "met")).toBe(true);
    expect(d.counts.criteria[0]).toMatchObject({ key: "sessions_held", count: 5 });
    expect(h.outbox("experiment.decided")).toEqual([
      { experiment_id: SEED, decision: "pass", fallback: null },
    ]);
    expect(h.stack.experiments.get(h.lead(), SEED).state).toBe("decided");
    expect((await problem(() => decide(h, { decision: "fail" }))).codes).toEqual(["not_decidable"]);
  });
  it("V20: fail with a fallback is recorded and changes no rule, ICP, routing or offer", () => {
    const h = buildPipelineHarness();
    cohort(h, { held: 2 });
    const watched = [
      "routing_rule_set",
      "icp_definition",
      "engagement_offer",
      "offer_version",
      "sql_rule",
      "message",
      "offer_session_booking",
    ];
    const before = watched.map((t) => h.count(t));
    const d = decide(h, { decision: "fail", fallback: "prioritise_offer6_icp2" });
    expect(d).toMatchObject({ decision: "fail", fallback: "prioritise_offer6_icp2" });
    expect(watched.map((t) => h.count(t))).toEqual(before);
    expect(h.outbox("experiment.decided")).toEqual([
      { experiment_id: SEED, decision: "fail", fallback: "prioritise_offer6_icp2" },
    ]);
  });
  it("V21: a suppressed or unsubscribed cohort contact is shown not contactable and counts toward neither target nor attempts", () => {
    const h = buildPipelineHarness();
    h.stack.experiments.start(h.operator(), SEED, {
      startedOn: h.day(0).toISOString().slice(0, 10),
    });
    const ok = h.cohortAccount("cohort-ok");
    const pat = h.cohortAccount("cohort-pat", "pat.unsubscribed@example.org");
    h.unsubscribe({ id: pat.contactId, emailHash: pat.emailHash });
    h.stack.experiments.changeCohort(h.operator(), SEED, {
      add: [
        { accountId: ok.accountId, contactId: ok.contactId },
        { accountId: pat.accountId, contactId: pat.contactId },
      ],
    });
    const detail = h.stack.experiments.get(h.lead(), SEED);
    expect(detail.cohort.map((m) => [m.contactId, m.contactable, m.notContactableReason])).toEqual([
      [ok.contactId, true, null],
      [pat.contactId, false, "unsubscribed"],
    ]);
    for (const m of [ok, pat]) {
      h.stack.experiments.recordObservation(h.operator(), SEED, {
        kind: "contact_attempt",
        accountId: m.accountId,
        contactId: m.contactId,
        channel: "phone",
        text: "Phoned the account lead.",
        observedOn: h.day(1).toISOString().slice(0, 10),
      });
    }
    expect(h.stack.experiments.get(h.lead(), SEED).evaluation.contactAttempts).toBe(1);
  });
  it("V22: an operator, an AI actor and a system actor cannot decide, and the refusal is audited", async () => {
    const h = buildPipelineHarness();
    cohort(h, { held: 1 });
    expect(await problem(() => decide(h, { decision: "inconclusive" }, h.operator()))).toEqual({
      status: 403,
      codes: ["forbidden", "experiments.decide"],
    });
    for (const type of ["ai", "system"] as const) {
      expect(
        await problem(() => decide(h, { decision: "inconclusive" }, h.automated(type))),
      ).toEqual({
        status: 403,
        codes: ["human_required"],
      });
    }
    expect(h.count("experiment_decision")).toBe(0);
    expect(
      h.rows(
        "SELECT id FROM audit_event WHERE action = 'experiment.decide.refused' AND outcome = 'denied'",
      ).length,
    ).toBe(3);
  });
});

describe("changing an experiment", () => {
  it("V23: after the contact phase starts a change needs a reason and keeps the earlier version", async () => {
    const h = buildPipelineHarness();
    h.stack.experiments.start(h.operator(), SEED, { startedOn: "2026-11-19" });
    const passBar = [
      { key: "sessions_held", threshold: 4, status: "hypothesis" },
      { key: "delay_and_owner", threshold: 3, status: "hypothesis" },
      { key: "agree_to_scoping", threshold: 2, status: "hypothesis" },
      { key: "funding_path", threshold: 1, status: "hypothesis" },
    ];
    expect(
      (await problem(() => h.stack.experiments.revise(h.operator(), SEED, { passBar }))).codes,
    ).toEqual(["reason_required_after_contact"]);
    const revised = h.stack.experiments.revise(h.operator(), SEED, {
      passBar,
      reason: "Five sessions proved hard to book.",
    });
    expect(revised).toMatchObject({ versionNo: 2 });
    expect(revised.passBar[0]).toMatchObject({ key: "sessions_held", threshold: 4 });
    const detail = h.stack.experiments.get(h.lead(), SEED);
    expect(detail.revisions).toHaveLength(1);
    expect(detail.revisions[0]).toMatchObject({
      versionNo: 2,
      reason: "Five sessions proved hard to book.",
    });
    expect(JSON.stringify(detail.revisions[0]?.before)).toContain('"threshold":5');
  });
  it("lets a draft be changed without a revision", () => {
    const h = buildPipelineHarness();
    const e = h.stack.experiments.revise(h.operator(), SEED, { endsOn: "2027-01-01" });
    expect(e.endsOn).toBe("2027-01-01");
    expect(h.count("experiment_revision")).toBe(0);
  });
  it("extend records a revision with the new end date and keeps the experiment running", async () => {
    const h = buildPipelineHarness();
    cohort(h, { held: 1 });
    expect((await problem(() => decide(h, { decision: "extend" }))).codes).toEqual([
      "end_date_required",
    ]);
    expect(
      (await problem(() => decide(h, { decision: "fail", newEndsOn: "2027-01-01" }))).codes,
    ).toEqual(["end_date_not_allowed"]);
    const d = decide(h, { decision: "extend", newEndsOn: "2027-01-10" });
    expect(d).toMatchObject({ decision: "extend", newEndsOn: "2027-01-10" });
    const e = h.stack.experiments.get(h.lead(), SEED);
    expect(e).toMatchObject({ state: "running", endsOn: "2027-01-10", versionNo: 2 });
    expect(e.revisions).toHaveLength(1);
  });
  it("reads a running experiment past its end date as awaiting a decision", () => {
    const h = buildPipelineHarness();
    cohort(h, { held: 1 });
    expect(h.stack.experiments.get(h.lead(), SEED).state).toBe("running");
    h.advanceToDay(20);
    expect(h.stack.experiments.get(h.lead(), SEED).state).toBe("awaiting_decision");
    expect(decide(h, { decision: "inconclusive" }).decision).toBe("inconclusive");
  });
  it("creates further experiments with the same structure, refusing a duplicate key or a bad design", async () => {
    const h = buildPipelineHarness();
    const base = h.stack.experiments.get(h.lead(), SEED);
    const input = {
      key: "offer6-validation",
      name: "Offer 6 validation",
      hypothesis: "A second hypothesis.",
      design: base.design,
      passBar: base.passBar,
    };
    const created = h.stack.experiments.create(h.operator(), input);
    expect(created).toMatchObject({ key: "offer6-validation", state: "draft", versionNo: 1 });
    expect((await problem(() => h.stack.experiments.create(h.operator(), input))).codes).toEqual([
      "experiment_key_exists",
    ]);
    expect(
      (
        await problem(() =>
          h.stack.experiments.create(h.operator(), {
            ...input,
            key: "other-key",
            design: { phases: [] },
          }),
        )
      ).codes,
    ).toEqual(["design_invalid"]);
  });
});

describe("what the experiment never does", () => {
  it("builds a cohort without sending anything, and checks every free text", async () => {
    const h = buildPipelineHarness();
    cohort(h, { held: 2 });
    expect(h.outbox("message.sent")).toEqual([]);
    expect(h.count("send_attempt")).toBe(0);
    expect(
      (
        await problem(() =>
          h.stack.experiments.recordObservation(h.operator(), SEED, {
            kind: "note",
            text: "Patient: Jordan Testcase, MRN: 00123456, admitted.",
            observedOn: "2026-11-20",
          }),
        )
      ).codes,
    ).toEqual(["phi_guard"]);
    expect(
      (
        await problem(() =>
          decide(h, { decision: "inconclusive", rationale: "It showed the data is AI-ready." }),
        )
      ).codes,
    ).toEqual(["restricted_phrase"]);
    expect(h.count("experiment_observation")).toBe(0);
  });
  it("refuses cohort changes with an unknown account or a contact of another account", async () => {
    const h = buildPipelineHarness();
    const a = h.cohortAccount("cohort-a");
    const b = h.cohortAccount("cohort-b");
    expect(
      (
        await problem(() =>
          h.stack.experiments.changeCohort(h.operator(), SEED, { add: [{ accountId: "nope" }] }),
        )
      ).codes,
    ).toEqual(["unknown_account"]);
    expect(
      (
        await problem(() =>
          h.stack.experiments.changeCohort(h.operator(), SEED, {
            add: [{ accountId: a.accountId, contactId: b.contactId }],
          }),
        )
      ).codes,
    ).toEqual(["contact_not_in_account"]);
    const cohortNow = h.stack.experiments.changeCohort(h.operator(), SEED, {
      add: [{ accountId: a.accountId, contactId: a.contactId }],
    });
    const removed = h.stack.experiments.changeCohort(h.operator(), SEED, {
      remove: [{ memberId: cohortNow[0]!.id, reason: "Not a fit for the cohort." }],
    });
    expect(removed[0]?.removedAt).not.toBeNull();
    expect(h.stack.experiments.get(h.lead(), SEED).evaluation.criteria[0]?.count).toBe(0);
  });
});
