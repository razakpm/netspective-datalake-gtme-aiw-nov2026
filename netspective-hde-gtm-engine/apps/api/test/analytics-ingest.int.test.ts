import { describe, expect, it } from "vitest";
import { buildPipelineHarness, type FixtureStep } from "../test-support/pipeline-harness.js";

// Feature 012 task T038 (quickstart V32): the fact ledger is built from the outbox, once per event, replayable.
const facts = (h: ReturnType<typeof buildPipelineHarness>, kind?: string) =>
  h.rows<{
    kind: string;
    account_id: string;
    offer_key: string | null;
    subject_id: string;
    details_json: string;
  }>(
    `SELECT kind, account_id, offer_key, subject_id, details_json FROM analytics_fact ${kind ? "WHERE kind = ?" : ""} ORDER BY rowid`,
    ...(kind ? [kind] : []),
  );

describe("analytics ingestion", () => {
  it("appends one fact per relevant event with the event's time, the offer and codes only", () => {
    const h = buildPipelineHarness();
    const steps: FixtureStep[] = [
      { day: 0, account: "ingest-a", step: "account_created" },
      { day: 1, account: "ingest-a", step: "researched" },
      { day: 2, account: "ingest-a", step: "icp_assessed", fit: "strong", icp: 1 },
      { day: 3, account: "ingest-a", step: "hypothesis_created" },
      { day: 4, account: "ingest-a", step: "offer_requested", offer: 1 },
      { day: 5, account: "ingest-a", step: "workshop_booked", offer: 1 },
      { day: 6, account: "ingest-a", step: "workshop_held", offer: 1 },
      {
        day: 6,
        account: "ingest-a",
        step: "findings_recorded",
        offer: 1,
        delay: "Sender onboarding",
        owner: "named",
        confirmation: "confirmed",
      },
    ];
    h.play(steps);
    const r = h.stack.ingest.run();
    expect(r.read).toBeGreaterThan(0);
    const kinds = facts(h).map((f) => f.kind);
    expect(kinds).toEqual(
      expect.arrayContaining([
        "icp_fit",
        "account_researched",
        "hypothesis_created",
        "offer_requested",
        "workshop_booked",
        "workshop_held",
        "findings_recorded",
        "findings_delay_owner",
      ]),
    );
    const requested = facts(h, "offer_requested")[0]!;
    expect(requested.offer_key).toBe("offer-1");
    expect(
      h.one<{ occurred_at: string }>(
        "SELECT occurred_at FROM analytics_fact WHERE kind = 'offer_requested'",
      )?.occurred_at,
    ).toBe(h.day(4).toISOString());
    // codes only: no name, email or free text in any fact
    const text = JSON.stringify(h.rows("SELECT * FROM analytics_fact"));
    expect(text).not.toMatch(/@|example\.org|Sender onboarding/);
  });
  it("does not count a download as a session request, and keeps it out of the Offer 1 request fact", () => {
    const h = buildPipelineHarness();
    h.play([{ day: 0, account: "dl-a", step: "lead_magnet_downloaded", offer: 5 }]);
    h.stack.ingest.run();
    expect(facts(h, "lead_magnet_downloaded")).toHaveLength(1);
    expect(facts(h, "offer_requested")).toHaveLength(0);
  });
  it("is idempotent: running twice, or replaying from the start, adds no duplicate", () => {
    const h = buildPipelineHarness();
    h.play([
      { day: 0, account: "replay-a", step: "account_created" },
      { day: 1, account: "replay-a", step: "offer_requested", offer: 6 },
      { day: 2, account: "replay-a", step: "workshop_booked", offer: 6 },
    ]);
    h.stack.ingest.run();
    const n = h.count("analytics_fact");
    expect(n).toBeGreaterThan(0);
    expect(h.stack.ingest.run()).toMatchObject({ read: 0, ingested: 0 });
    h.db.raw
      .prepare(
        "UPDATE analytics_cursor SET last_occurred_at = '1970-01-01T00:00:00.000Z', last_event_id = ''",
      )
      .run();
    expect(h.stack.ingest.run().ingested).toBe(0);
    expect(h.count("analytics_fact")).toBe(n);
  });
  it("keeps the account's current fit for the ICP filter, following icp.fit_assessed", () => {
    const h = buildPipelineHarness();
    h.play([
      { day: 0, account: "fit-a", step: "icp_assessed", fit: "strong", icp: 1 },
      { day: 0, account: "fit-b", step: "icp_assessed", fit: "possible", icp: 2 },
    ]);
    h.stack.ingest.run();
    expect(h.rows("SELECT icp_key, fit_status FROM analytics_account ORDER BY icp_key")).toEqual([
      { icp_key: "icp1", fit_status: "strong" },
      { icp_key: "icp2", fit_status: "possible" },
    ]);
  });
  it("sets computedAt to the cursor time, and refresh ingests at once and returns the new time (V32)", () => {
    const h = buildPipelineHarness();
    expect(h.stack.ingest.computedAt()).toBe("1970-01-01T00:00:00.000Z");
    h.play([
      { day: 0, account: "refresh-a", step: "account_created" },
      { day: 1, account: "refresh-a", step: "researched" },
    ]);
    const before = h.stack.ingest.computedAt();
    const r = h.stack.kpis.refresh(h.reader());
    expect(r.ingested).toBe(1);
    expect(r.computedAt).toBe(h.now().toISOString());
    expect(r.computedAt > before).toBe(true);
    expect(h.stack.ingest.computedAt()).toBe(r.computedAt);
    h.play([{ day: 3, account: "refresh-a", step: "hypothesis_created" }]);
    expect(h.stack.kpis.refresh(h.reader()).ingested).toBe(1);
    expect(h.rows("SELECT id FROM audit_event WHERE action = 'analytics.refresh'").length).toBe(2);
  });
  it("ignores intent events except nba.decided, and counts an accepted invitation as invited", () => {
    const h = buildPipelineHarness();
    const a = h.account("nba-a");
    h.emit("intent.assessed", {
      assessment_id: "x",
      account_id: a.id,
      confidence: "low",
      buying_stage: "no_signal",
    });
    h.emit("nba.proposed", {
      action_id: "n1",
      account_id: a.id,
      action: "invite_offer_1",
      assisted: false,
      supersedes: null,
    });
    h.emit("nba.decided", {
      action_id: "n1",
      account_id: a.id,
      action: "invite_offer_1",
      decision: "accept",
      reason_code: null,
    });
    h.emit("nba.decided", {
      action_id: "n2",
      account_id: a.id,
      action: "research_account",
      decision: "reject",
      reason_code: "wrong_timing",
    });
    h.stack.ingest.run();
    expect(
      facts(h)
        .map((f) => f.kind)
        .sort(),
    ).toEqual(["invite_accepted", "nba_decided", "nba_decided"]);
    expect(facts(h, "invite_accepted")[0]?.offer_key).toBe("offer-1");
  });
  it("records the pipeline's own events as facts, a closed outcome once and a correction apart", () => {
    const h = buildPipelineHarness();
    const a = h.account("pipe-a");
    const o = h.stack.pipeline.open(h.operator(), { accountId: a.id, reasonCode: "new_interest" });
    h.stack.pipeline.move(h.operator(), o.id, { to: "proposal", reasonCode: "buyer_confirmed" });
    const won = h.stack.pipeline.move(h.operator(), o.id, {
      to: "won",
      reasonCode: "scope_agreed",
      outcome: { offerKey: "offer-1" },
    });
    h.stack.outcomes.correct(h.operator(), o.id, {
      correctsId: won.outcomes[0]!.id,
      correctionReason: "The notes changed.",
    });
    h.stack.ingest.run();
    expect(facts(h, "opportunity_created")).toHaveLength(1);
    expect(facts(h, "stage_changed").map((f) => JSON.parse(f.details_json).to_stage)).toEqual([
      "target_identified",
      "proposal",
      "won",
    ]);
    expect(facts(h, "proposal_sent")).toHaveLength(1);
    expect(facts(h, "outcome_recorded")).toHaveLength(1);
    expect(facts(h, "outcome_won")).toHaveLength(1);
    expect(facts(h, "outcome_corrected")).toHaveLength(1);
  });
});
