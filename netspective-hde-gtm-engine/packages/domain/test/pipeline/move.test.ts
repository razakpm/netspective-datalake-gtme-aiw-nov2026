import { describe, expect, it } from "vitest";
import { canMove, type MoveFacts } from "../../src/pipeline/index.js";

// Feature 012 (FR-004, FR-005, FR-009, research R-03): who may move an opportunity, and where.
const human = { type: "human" as const };
const facts = (over: Partial<MoveFacts> = {}): MoveFacts => ({
  sqlMet: false,
  latestOutcome: null,
  reasonCode: "progress",
  ...over,
});

describe("canMove", () => {
  it("lets a person move forward to any open stage up to proposal with a reason", () => {
    expect(canMove("researched", "icp_matched", facts(), human)).toEqual({
      ok: true,
      kind: "forward",
    });
    expect(canMove("researched", "scoping", facts(), human)).toEqual({ ok: true, kind: "forward" });
    expect(canMove("scoping", "proposal", facts(), human)).toEqual({ ok: true, kind: "forward" });
  });
  it("lets a person move backward with a backward reason", () => {
    expect(canMove("session_held", "engaged", facts({ reasonCode: "correction" }), human)).toEqual({
      ok: true,
      kind: "backward",
    });
    expect(canMove("proposal", "scoping", facts({ reasonCode: "buyer_regressed" }), human)).toEqual(
      {
        ok: true,
        kind: "backward",
      },
    );
  });
  it("refuses a move to the same stage", () => {
    expect(canMove("engaged", "engaged", facts(), human)).toEqual({
      ok: false,
      code: "same_stage",
    });
  });
  it("refuses 'qualified' unless the SQL rule is met and the latest outcome is qualified", () => {
    expect(canMove("session_held", "qualified", facts(), human)).toEqual({
      ok: false,
      code: "sql_not_met",
    });
    expect(canMove("session_held", "qualified", facts({ sqlMet: true }), human)).toEqual({
      ok: false,
      code: "sql_not_met",
    });
    expect(
      canMove("session_held", "qualified", facts({ sqlMet: true, latestOutcome: "defer" }), human),
    ).toEqual({ ok: false, code: "sql_not_met" });
    expect(
      canMove(
        "session_held",
        "qualified",
        facts({ sqlMet: false, latestOutcome: "qualified" }),
        human,
      ),
    ).toEqual({ ok: false, code: "sql_not_met" });
    expect(
      canMove(
        "session_held",
        "qualified",
        facts({ sqlMet: true, latestOutcome: "qualified" }),
        human,
      ),
    ).toEqual({ ok: true, kind: "forward" });
  });
  it("refuses 'won' unless the stage is proposal", () => {
    expect(canMove("scoping", "won", facts({ reasonCode: "scope_agreed" }), human)).toEqual({
      ok: false,
      code: "proposal_required",
    });
    expect(canMove("proposal", "won", facts({ reasonCode: "scope_agreed" }), human)).toEqual({
      ok: true,
      kind: "close",
    });
  });
  it("needs a reason, from the list for the target, to close", () => {
    for (const to of ["lost", "deferred", "disqualified"] as const) {
      expect(canMove("engaged", to, facts({ reasonCode: null }), human)).toEqual({
        ok: false,
        code: "reason_required",
      });
      expect(canMove("engaged", to, facts({ reasonCode: "not-a-reason" }), human)).toEqual({
        ok: false,
        code: "reason_invalid",
      });
    }
    expect(canMove("engaged", "lost", facts({ reasonCode: "no_budget" }), human)).toEqual({
      ok: true,
      kind: "close",
    });
    expect(
      canMove("engaged", "deferred", facts({ reasonCode: "no_economic_buyer" }), human),
    ).toEqual({
      ok: true,
      kind: "close",
    });
    expect(
      canMove("engaged", "disqualified", facts({ reasonCode: "icp_excluded" }), human),
    ).toEqual({
      ok: true,
      kind: "close",
    });
    // a reason from another list is not accepted
    expect(canMove("engaged", "disqualified", facts({ reasonCode: "no_budget" }), human)).toEqual({
      ok: false,
      code: "reason_invalid",
    });
  });
  it("needs a reason for every forward and backward move", () => {
    expect(canMove("researched", "engaged", facts({ reasonCode: null }), human)).toEqual({
      ok: false,
      code: "reason_required",
    });
    expect(canMove("engaged", "researched", facts({ reasonCode: null }), human)).toEqual({
      ok: false,
      code: "reason_required",
    });
    expect(canMove("engaged", "researched", facts({ reasonCode: "progress" }), human)).toEqual({
      ok: false,
      code: "reason_invalid",
    });
  });
  it("refuses every move from a closed opportunity", () => {
    for (const from of ["won", "lost", "deferred", "disqualified"] as const) {
      expect(canMove(from, "scoping", facts(), human)).toEqual({
        ok: false,
        code: "opportunity_closed",
      });
      expect(canMove(from, "lost", facts({ reasonCode: "timing" }), human)).toEqual({
        ok: false,
        code: "opportunity_closed",
      });
    }
  });
  it("refuses AI and system actors every manual move, before any other check", () => {
    for (const type of ["ai", "system"] as const) {
      expect(canMove("researched", "engaged", facts(), { type })).toEqual({
        ok: false,
        code: "human_required",
      });
      expect(canMove("proposal", "won", facts({ reasonCode: "scope_agreed" }), { type })).toEqual({
        ok: false,
        code: "human_required",
      });
      expect(canMove("won", "scoping", facts(), { type })).toEqual({
        ok: false,
        code: "human_required",
      });
    }
  });
  it("refuses an unknown stage", () => {
    expect(canMove("researched", "negotiation" as never, facts(), human)).toEqual({
      ok: false,
      code: "stage_unknown",
    });
    expect(canMove("nowhere" as never, "researched", facts(), human)).toEqual({
      ok: false,
      code: "stage_unknown",
    });
  });
});
