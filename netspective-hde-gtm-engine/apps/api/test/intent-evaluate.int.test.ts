import { describe, expect, it } from "vitest";
import { buildIntentHarness, type IntentHarness } from "../test-support/intent-harness.js";
import { resolves } from "../test-support/intent-refs.js";

// Feature 011 task T027 (quickstart V7 to V11, V15 to V19): choosing the next best action only from the allowed set.

const removedRule = (r: Awaited<ReturnType<IntentHarness["evaluated"]>>, action: string) =>
  r.action!.removed.find((x) => x.action === action)?.rule ?? null;

describe("choosing an action with the assistant off", () => {
  it("V7: summitcare-health gets research account or do nothing, with evidence", async () => {
    const h = buildIntentHarness();
    const r = await h.evaluated(h.summitcare().o.id);
    expect(["research_account", "do_nothing"]).toContain(r.action!.action);
    expect(r.action!.evidenceRefs.length).toBeGreaterThan(0);
    expect(r.action!.assisted).toBe(false);
  });

  it("V8: helixbio gets do nothing; no offer, call or outreach is allowed", async () => {
    const h = buildIntentHarness();
    const r = await h.evaluated(h.helixbio().o.id);
    expect(["do_nothing", "disqualify_or_defer"]).toContain(r.action!.action);
    for (const a of [
      "invite_offer_1",
      "invite_offer_6",
      "offer_offer_5",
      "schedule_call",
      "request_artifact",
    ])
      expect(removedRule(r, a), a).toBe("icp_excluded");
  });

  it("V9: Scenario G: with Offer 6 full, no ICP 2 account is invited to it; an alternative is explained", async () => {
    const h = buildIntentHarness();
    const { o } = h.riverbend();
    expect((await h.evaluated(o.id)).action!.action).toBe("invite_offer_6");
    h.fillOffer6();
    const r = await h.evaluated(o.id);
    expect(r.action!.action).not.toBe("invite_offer_6");
    expect(removedRule(r, "invite_offer_6")).toBe("offer_full");
    expect(r.action!.removed.find((x) => x.action === "invite_offer_6")!.facts).toContain(
      "capacity=exhausted",
    );
    expect(r.action!.why.wouldChange).toMatch(/full offer/);
    expect(r.action!.alternatives.length).toBeGreaterThan(0);
  });

  it("matches feature 006's routing for the same account", async () => {
    const h = buildIntentHarness();
    const { o, c } = h.riverbend();
    const rec = await h.recommendations.recommend(h.operator(), {
      accountId: o.id,
      contactId: c.id,
    });
    const r = await h.evaluated(o.id);
    expect(rec.offerKey).toBe("pilot-input-trace-workshop");
    expect(r.action!.action).toBe("invite_offer_6");
  });

  it("V11: an unsubscribed contact removes every contact action; account-level actions remain", async () => {
    const h = buildIntentHarness();
    const { o, c } = h.northvale();
    h.unsubscribe(c);
    const r = await h.evaluated(o.id);
    for (const a of ["invite_offer_1", "offer_offer_5", "request_artifact"])
      expect(removedRule(r, a), a).toBe("target_not_contactable");
    expect(r.action!.action).toBe("research_account");
    expect(r.action!.removed.find((x) => x.action === "invite_offer_1")!.facts[0]).toMatch(
      /=suppressed$/,
    );
  });

  it("V17 and V19: every action has a template explanation answering the four questions, and is not assisted", async () => {
    const h = buildIntentHarness();
    for (const id of [
      h.northvale().o.id,
      h.summitcare().o.id,
      h.helixbio().o.id,
      h.riverbend().o.id,
    ]) {
      const a = (await h.evaluated(id)).action!;
      expect(a.assisted).toBe(false);
      expect(a.fallbackReason).toBeNull();
      for (const k of ["this", "now", "person", "wouldChange"])
        expect(a.why[k]!.length).toBeGreaterThan(0);
    }
  });

  it("V18: stores evidence that resolves, the removed actions with their rule, and everything FR-016 lists", async () => {
    const h = buildIntentHarness();
    const { o } = h.northvale();
    const a = (await h.evaluated(o.id)).action!;
    expect(a.action).toBe("invite_offer_1");
    expect(a.target.kind).toBe("contact");
    for (const ref of a.evidenceRefs as { kind: string; id: string }[])
      expect(resolves(h.db, ref)).toBe(true);
    expect(a.removed.every((x) => x.rule.length > 0)).toBe(true);
    expect(a).toMatchObject({
      urgency: "normal",
      confidence: "medium",
      ownerRole: "gtm_operator",
      approval: "decide",
      rulesVersion: "intent-rules-1",
    });
    expect(Date.parse(a.reviewAt) - h.now().getTime()).toBe(14 * 86_400_000);
    expect(a.alternatives.length).toBeLessThanOrEqual(2);
    expect(a.contradictingRefs).toEqual([]);
    expect(h.outbox("nba.proposed")).toEqual([
      {
        action_id: a.id,
        account_id: o.id,
        action: "invite_offer_1",
        assisted: false,
        supersedes: null,
      },
    ]);
    expect(h.audit("nba.propose")).toHaveLength(1);
    expect(() =>
      h.db.raw
        .prepare("UPDATE next_best_action SET evidence_refs_json = '[]' WHERE id = ?")
        .run(a.id),
    ).toThrow();
  });

  it("links contradictory evidence on the action (constitution I)", async () => {
    const h = buildIntentHarness();
    const { o, s } = h.northvale();
    const other = h.signal(o.id);
    h.contradict(s, other);
    const a = (await h.evaluated(o.id)).action!;
    expect(a.contradictingRefs).toEqual(
      expect.arrayContaining([
        { kind: "signal", id: s },
        { kind: "signal", id: other },
      ]),
    );
  });

  it("keeps one open action: an unchanged re-evaluation keeps it, a changed one supersedes it", async () => {
    const h = buildIntentHarness();
    const { o } = h.riverbend();
    const first = (await h.evaluated(o.id)).action!;
    const again = (await h.evaluated(o.id)).action!;
    expect(again.id).toBe(first.id);
    expect(h.audit("nba.recheck")).toHaveLength(1);
    h.fillOffer6();
    const next = (await h.evaluated(o.id)).action!;
    expect(next.id).not.toBe(first.id);
    const old = h.actions.get(h.operator(), first.id);
    expect(old).toMatchObject({
      state: "superseded",
      supersededBy: next.id,
      supersededReason: "capacity",
    });
    expect(h.outbox("nba.proposed").at(-1)).toMatchObject({ supersedes: first.id });
    const open = h.db.raw
      .prepare(
        "SELECT count(*) n FROM next_best_action WHERE account_id = ? AND state IN ('open','snoozed')",
      )
      .get(o.id) as { n: number };
    expect(open.n).toBe(1);
  });

  it("two evaluations at once leave one open action", async () => {
    const h = buildIntentHarness();
    const { o } = h.northvale();
    await Promise.all([h.evaluate(o.id), h.evaluate(o.id), h.evaluate(o.id)]);
    const open = h.db.raw
      .prepare(
        "SELECT count(*) n FROM next_best_action WHERE account_id = ? AND state IN ('open','snoozed')",
      )
      .get(o.id) as { n: number };
    expect(open.n).toBe(1);
  });
});

describe("choosing an action with the assistant on", () => {
  const output = (
    h: IntentHarness,
    n: ReturnType<IntentHarness["northvale"]>,
    over: Record<string, unknown> = {},
  ) => ({
    entityIds: { accountId: n.o.id, assessmentId: "$FIELD:assessmentId" },
    action: "invite_offer_1",
    target: { kind: "contact", id: n.c.id },
    alternatives: [{ action: "offer_offer_5", reason: "A lighter first step." }],
    why: {
      this: "The account fits ICP 1 and has a supported onboarding hypothesis.",
      now: "A current approved signal was observed this month.",
      person: "The integration lead owns sender onboarding.",
      wouldChange: "Offer 1 filling up, or a contradicting signal.",
    },
    evidenceRefs: [{ kind: "hypothesis", id: n.h }],
    reviewStatus: "unreviewed",
    ...over,
  });

  it("V15: a choice within the allowed set is stored assisted, with model and prompt version", async () => {
    const h = buildIntentHarness({ intentAi: true });
    const n = h.northvale();
    h.scriptModel(n.o.id, output(h, n));
    const a = (await h.evaluated(n.o.id)).action!;
    expect(a).toMatchObject({
      action: "invite_offer_1",
      assisted: true,
      promptVersion: "1.0.0",
      fallbackReason: null,
    });
    expect(a.model).toBeTruthy();
    expect(a.why.person).toBe("The integration lead owns sender onboarding.");
    const row = h.db.raw
      .prepare("SELECT ai_invocation_id FROM next_best_action WHERE id = ?")
      .get(a.id) as { ai_invocation_id: string };
    expect(row.ai_invocation_id).toBeTruthy();
    // The model saw identifiers, codes and approved texts only: never the contact's address.
    const sent = h.llm.calls.at(-1)!;
    expect(JSON.stringify(sent)).not.toContain("alex@northvale-hie.example");
  });

  it.each([
    ["an action outside the allowed set", { action: "invite_offer_6" }, "action_not_allowed"],
    [
      "evidence that was not supplied",
      { evidenceRefs: [{ kind: "signal", id: "s-made-up" }] },
      "unknown_evidence",
    ],
    ["an unknown target", { target: { kind: "contact", id: "c-elsewhere" } }, "unknown_target"],
    [
      "a restricted claim",
      {
        why: {
          this: "This makes the account AI-ready.",
          now: "Now.",
          person: "The lead.",
          wouldChange: "Nothing.",
        },
      },
      "restricted_claim",
    ],
    [
      "patient-like text",
      {
        why: {
          this: "Patient: Jordan Testcase, MRN: 00123456, admitted for observation.",
          now: "Now.",
          person: "The lead.",
          wouldChange: "Nothing.",
        },
      },
      "phi_guard",
    ],
  ])("V16: refuses %s, audits it and uses the fallback", async (_name, over, code) => {
    const h = buildIntentHarness({ intentAi: true });
    const n = h.northvale();
    h.scriptModel(n.o.id, output(h, n, over));
    const a = (await h.evaluated(n.o.id)).action!;
    expect(a).toMatchObject({ assisted: false, fallbackReason: code, action: "invite_offer_1" });
    const denied = h.audit("intent.assistant");
    expect(denied).toHaveLength(1);
    expect(JSON.parse(String(denied[0]!["after_summary"]))).toMatchObject({ codes: [code] });
    // Patient-like text also alerts an operator (constitution IV), with rule ids only.
    expect(h.outbox("operator.alert.phi").length).toBe(code === "phi_guard" ? 1 : 0);
  });

  it("V16: refuses an invalid shape (the gateway rejects it) and uses the fallback", async () => {
    const h = buildIntentHarness({ intentAi: true });
    const n = h.northvale();
    h.scriptModel(n.o.id, { action: "invite_offer_1", why: "because" });
    const a = (await h.evaluated(n.o.id)).action!;
    expect(a.assisted).toBe(false);
    expect(a.fallbackReason).toBe("invalid_output");
  });

  it("V17: with the assistant off nothing is sent to the model and every account still gets an action", async () => {
    const h = buildIntentHarness({ intentAi: false });
    const ids = [h.northvale().o.id, h.summitcare().o.id, h.helixbio().o.id];
    for (const id of ids) expect((await h.evaluated(id)).action).not.toBeNull();
    expect(h.llm.calls).toHaveLength(0);
  });
});
