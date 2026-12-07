import { describe, expect, it } from "vitest";
import {
  OFFER1_EXPERIMENT,
  countCriteria,
  evaluatePassBar,
  type ExperimentSnapshot,
} from "../../src/experiments/index.js";
import { heldSessions, session, snapshot } from "./snapshot.js";

// Feature 012 (FR-014, research R-07): each criterion is met, not met or incomplete, with the records behind it.
const bar = OFFER1_EXPERIMENT.passBar;
const evaluate = (s: ReturnType<typeof snapshot>) => evaluatePassBar(countCriteria(s), bar);
const state = (e: ReturnType<typeof evaluate>, key: string) =>
  e.criteria.find((c) => c.key === key)!;

const allMet = (): ExperimentSnapshot => ({
  ...heldSessions(5),
  accounts: [
    { accountId: "a-1", scopingDates: ["2026-12-10"], fundingStatus: "confirmed" },
    { accountId: "a-2", scopingDates: ["2026-12-10"], fundingStatus: "hypothesised" },
    { accountId: "a-3", scopingDates: [], fundingStatus: "none" },
    { accountId: "a-4", scopingDates: [], fundingStatus: "none" },
    { accountId: "a-5", scopingDates: [], fundingStatus: "none" },
  ],
});

describe("evaluatePassBar", () => {
  it("is met on every criterion when every threshold is reached", () => {
    const e = evaluate(allMet());
    expect(e.criteria.map((c) => [c.key, c.state, c.count, c.threshold])).toEqual([
      ["sessions_held", "met", 5, 5],
      ["delay_and_owner", "met", 5, 3],
      ["agree_to_scoping", "met", 2, 2],
      ["funding_path", "met", 2, 1],
    ]);
    expect(e.allMet).toBe(true);
    expect(e.anyNotMet).toBe(false);
    expect(e.anyIncomplete).toBe(false);
  });
  it("V17: four held sessions is not met, naming the records counted", () => {
    const e = evaluate(heldSessions(4));
    expect(state(e, "sessions_held")).toMatchObject({
      state: "not_met",
      count: 4,
      threshold: 5,
      recordIds: ["w-1", "w-2", "w-3", "w-4"],
    });
    expect(e.allMet).toBe(false);
  });
  it("V18: a held session with no finalised findings makes delay and owner incomplete, whatever the count", () => {
    const s = allMet();
    s.sessions = s.sessions.map((x, i) => (i < 2 ? { ...x, delaySources: null } : x));
    const e = evaluate(s);
    expect(state(e, "delay_and_owner")).toMatchObject({
      state: "incomplete",
      count: 3,
      missingIds: ["w-1", "w-2"],
    });
    expect(e.anyIncomplete).toBe(true);
    expect(e.allMet).toBe(false);
  });
  it("makes funding path incomplete when a held session's account has no qualification", () => {
    const s = allMet();
    s.accounts = s.accounts.map((a) => (a.accountId === "a-3" ? { ...a, fundingStatus: null } : a));
    expect(state(evaluate(s), "funding_path")).toMatchObject({
      state: "incomplete",
      missingIds: ["a-3"],
    });
  });
  it("is not met for fewer than the threshold of scoping agreements and never incomplete for sessions", () => {
    const e = evaluate({
      ...heldSessions(5),
      accounts: [{ accountId: "a-1", scopingDates: ["2026-12-10"], fundingStatus: "confirmed" }],
    });
    expect(state(e, "agree_to_scoping")).toMatchObject({ state: "not_met", count: 1 });
    expect(state(e, "sessions_held").state).toBe("met");
  });
  it("has the thresholds and statuses of the pass bar and reports an empty cohort as not met", () => {
    const e = evaluate(snapshot());
    expect(e.criteria.every((c) => c.state === "not_met" && c.status === "hypothesis")).toBe(true);
    expect(e.criteria.map((c) => c.threshold)).toEqual([5, 3, 2, 1]);
  });
  it("is identical on repeat", () => {
    expect(evaluate(allMet())).toEqual(evaluate(allMet()));
    expect(session("x").workshopId).toBe("w-x");
  });
});
