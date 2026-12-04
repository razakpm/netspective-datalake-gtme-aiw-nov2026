import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildIntentHarness, type IntentHarness } from "../test-support/intent-harness.js";

// Feature 011 task T037 (quickstart V20 to V24, FR-026a): accept, reject with a reason, snooze; approval rights;
// people only; nothing changes elsewhere.

const refusal = (fn: () => unknown): { status: number; codes: string[] } => {
  try {
    fn();
  } catch (e) {
    if (e instanceof HttpError) return { status: e.status, codes: e.codes ?? [] };
    throw e;
  }
  throw new Error("expected a refusal");
};

/** Replace the account's open action with one of the given kind (decisions do not depend on how it came). */
function openAction(
  h: IntentHarness,
  accountId: string,
  action: string,
  approval: "none" | "decide" | "approve",
) {
  const cur = h.current(accountId).action!;
  const at = h.now().toISOString();
  h.db.transaction((tx) => {
    tx.prepare(
      "UPDATE next_best_action SET state = 'superseded', superseded_reason = 'inputs_changed', superseded_by = ? WHERE id = ?",
    ).run(`nba-${action}`, cur.id);
    tx.prepare(
      `INSERT INTO next_best_action (id, account_id, assessment_id, action, target_kind, target_id, reason, why_json,
         evidence_refs_json, contradicting_refs_json, urgency, confidence, owner_role, approval, review_at,
         alternatives_json, allowed_json, assisted, state, rules_version, created_at, updated_at)
       SELECT ?, account_id, assessment_id, ?, 'account', account_id, reason, why_json, evidence_refs_json, '[]',
         'high', confidence, 'sales_service_lead', ?, review_at, '[]', allowed_json, 0, 'open', rules_version, ?, ?
       FROM next_best_action WHERE id = ?`,
    ).run(`nba-${action}`, action, approval, at, at, cur.id);
  });
  return `nba-${action}`;
}

const counts = (h: IntentHarness) =>
  Object.fromEntries(
    [
      "message",
      "campaign",
      "offer_session_booking",
      "suppression_record",
      "email_optout",
      "qualification",
      "qualification_outcome",
      "workshop",
    ].map((t) => [t, (h.db.raw.prepare(`SELECT count(*) n FROM ${t}`).get() as { n: number }).n]),
  );

describe("deciding a next best action", () => {
  it("V20: accepting records the owner and due date, sends and changes nothing, and is published", async () => {
    const h = buildIntentHarness();
    const { o } = h.northvale();
    const a = (await h.evaluated(o.id)).action!;
    expect(a.action).toBe("invite_offer_1");
    const before = counts(h);
    const d = h.actions.decide(h.operator(), a.id, { decision: "accept", dueOn: "2026-11-25" });
    expect(d.state).toBe("accepted");
    expect(d.decisions).toEqual([
      expect.objectContaining({
        decision: "accept",
        ownerUserId: "operator-1",
        dueOn: "2026-11-25",
        decidedBy: "operator-1",
      }),
    ]);
    expect(counts(h)).toEqual(before);
    expect(h.outbox("nba.decided")).toEqual([
      {
        action_id: a.id,
        account_id: o.id,
        action: "invite_offer_1",
        decision: "accept",
        reason_code: null,
      },
    ]);
    expect(h.audit("nba.decide").map((x) => x["outcome"])).toEqual(["success"]);
  });

  it("accepting without a due date takes the review date and the action's owner role", async () => {
    const h = buildIntentHarness();
    const a = (await h.evaluated(h.northvale().o.id)).action!;
    const d = h.actions.decide(h.operator(), a.id, { decision: "accept" });
    expect(d.decisions[0]).toMatchObject({
      dueOn: a.reviewAt.slice(0, 10),
      ownerRole: "gtm_operator",
    });
  });

  it("V21: rejecting needs a reason from the list; notes are checked for patient-like text", async () => {
    const h = buildIntentHarness();
    const a = (await h.evaluated(h.northvale().o.id)).action!;
    expect(refusal(() => h.actions.decide(h.operator(), a.id, { decision: "reject" }))).toEqual({
      status: 400,
      codes: ["reason_required"],
    });
    expect(
      refusal(() =>
        h.actions.decide(h.operator(), a.id, { decision: "reject", reasonCode: "because" }),
      ).status,
    ).toBe(400);
    expect(
      refusal(() =>
        h.actions.decide(h.operator(), a.id, {
          decision: "reject",
          reasonCode: "other",
          notes: "Patient: Jordan Testcase, MRN: 00123456.",
        }),
      ).status,
    ).toBe(422);
    const d = h.actions.decide(h.operator(), a.id, {
      decision: "reject",
      reasonCode: "wrong_timing",
      notes: "Budget cycle is next quarter.",
    });
    expect(d).toMatchObject({ state: "rejected" });
    expect(d.decisions[0]).toMatchObject({
      reasonCode: "wrong_timing",
      notes: "Budget cycle is next quarter.",
    });
    expect(h.outbox("nba.decided").at(-1)).toMatchObject({
      decision: "reject",
      reason_code: "wrong_timing",
    });
    expect(JSON.stringify(h.outbox("nba.decided"))).not.toContain("Budget cycle");
  });

  it("V22: snoozing takes a date at most 30 days ahead", async () => {
    const h = buildIntentHarness();
    const a = (await h.evaluated(h.northvale().o.id)).action!;
    const day = (n: number) =>
      new Date(h.now().getTime() + n * 86_400_000).toISOString().slice(0, 10);
    expect(
      refusal(() =>
        h.actions.decide(h.operator(), a.id, { decision: "snooze", snoozedUntil: day(40) }),
      ),
    ).toEqual({
      status: 400,
      codes: ["snooze_too_far"],
    });
    expect(
      refusal(() =>
        h.actions.decide(h.operator(), a.id, { decision: "snooze", snoozedUntil: day(0) }),
      ).codes,
    ).toEqual(["snooze_in_past"]);
    const d = h.actions.decide(h.operator(), a.id, { decision: "snooze", snoozedUntil: day(10) });
    expect(d).toMatchObject({ state: "snoozed", snoozedUntil: day(10) });
  });

  it("V23: an action needing approval needs intent.approve; the refusal is audited", async () => {
    const h = buildIntentHarness();
    const { o } = h.northvale();
    await h.evaluate(o.id);
    const id = openAction(h, o.id, "prepare_paid_scope", "approve");
    expect(refusal(() => h.actions.decide(h.operator(), id, { decision: "accept" }))).toEqual({
      status: 403,
      codes: ["approval_required", "intent.approve"],
    });
    expect(h.audit("nba.decide").map((x) => x["outcome"])).toEqual(["denied"]);
    expect(h.actions.decide(h.lead(), id, { decision: "accept" }).state).toBe("accepted");
  });

  it("V24: AI and system actors cannot decide; readers cannot either", async () => {
    const h = buildIntentHarness();
    const a = (await h.evaluated(h.northvale().o.id)).action!;
    for (const t of ["ai", "system"] as const)
      expect(
        refusal(() => h.actions.decide(h.automated(t), a.id, { decision: "accept" })),
      ).toMatchObject({ status: 403, codes: ["human_required"] });
    expect(refusal(() => h.actions.decide(h.reader(), a.id, { decision: "accept" }))).toMatchObject(
      { status: 403, codes: ["forbidden", "intent.decide"] },
    );
  });

  it("refuses a decision on an action that is not open, and keeps decisions unchanged", async () => {
    const h = buildIntentHarness();
    const a = (await h.evaluated(h.northvale().o.id)).action!;
    h.actions.decide(h.operator(), a.id, { decision: "accept" });
    expect(
      refusal(() =>
        h.actions.decide(h.operator(), a.id, { decision: "reject", reasonCode: "other" }),
      ),
    ).toMatchObject({
      status: 409,
      codes: ["action_not_open"],
    });
    expect(
      refusal(() => h.actions.decide(h.operator(), "nba-missing", { decision: "accept" })).status,
    ).toBe(404);
    expect(() => h.db.raw.prepare("UPDATE nba_decision SET notes = 'x'").run()).toThrow(
      /never changes/,
    );
  });

  it("FR-026a: a rejected action is not proposed again for 30 days unless an input changes; then the rejection shows", async () => {
    const h = buildIntentHarness();
    const { o } = h.northvale();
    const a = (await h.evaluated(o.id)).action!;
    h.actions.decide(h.operator(), a.id, { decision: "reject", reasonCode: "wrong_timing" });
    const next = (await h.evaluated(o.id)).action!;
    expect(next.action).not.toBe("invite_offer_1");
    expect(next.removed.find((x) => x.action === "invite_offer_1")!.rule).toBe("rejected_recently");
    h.signal(o.id);
    const changed = (await h.evaluated(o.id)).action!;
    expect(changed.action).toBe("invite_offer_1");
    expect(changed.earlierRejection).toMatchObject({ reasonCode: "wrong_timing" });
  });
});
