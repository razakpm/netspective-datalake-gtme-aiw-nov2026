import { describe, expect, it } from "vitest";
import {
  allowedActions,
  CONTACT_ACTIONS,
  EXCLUDED_FIT_ACTIONS,
  LOW_CONFIDENCE_ACTIONS,
  NBA_ACTIONS,
  INTENT_RULES_V1 as R,
  type AllowedResult,
  type IntentState,
  type NbaAction,
  type RuleId,
} from "../../src/index.js";
import { FIXTURE_NAMES, state } from "./fixtures.js";
import { mutations, permissive } from "./permissive.js";

// Feature 011 tasks T024 and T033 (research R-05): exhaustive tables for allowedActions.

const by = (r: AllowedResult, rule: RuleId) =>
  r.removed.filter((x) => x.rules.includes(rule)).map((x) => x.action);
const firstRule = (r: AllowedResult, action: NbaAction) =>
  r.removed.find((x) => x.action === action)?.rule ?? null;
const except = (keep: readonly NbaAction[]) => NBA_ACTIONS.filter((a) => !keep.includes(a));
const run = (s: IntentState) => allowedActions(s, R);

describe("the permissive base", () => {
  it("allows everything but the other ICP's offer", () => {
    const r = run(permissive());
    expect(r.band).toBe("high");
    expect(r.removed.map((x) => x.action)).toEqual(["invite_offer_6"]);
    expect(firstRule(r, "invite_offer_6")).toBe("icp_offer_mismatch");
  });
});

describe("each rule alone removes exactly its actions", () => {
  const cases: [RuleId, (s: IntentState) => void, readonly NbaAction[]][] = [
    ["icp_excluded", (s) => void (s.icp.fit = "excluded"), except(EXCLUDED_FIT_ACTIONS)],
    ["icp_excluded", (s) => void (s.icp.onHold = true), except(EXCLUDED_FIT_ACTIONS)],
    ["icp_unknown", (s) => void (s.icp.fit = "unknown"), except(LOW_CONFIDENCE_ACTIONS)],
    [
      "target_not_contactable",
      (s) => {
        for (const c of s.contacts)
          Object.assign(c, { contactable: false, blockedBy: "suppressed" });
      },
      CONTACT_ACTIONS,
    ],
    ["target_not_contactable", (s) => void (s.accountSuppressed = true), CONTACT_ACTIONS],
    ["no_contact", (s) => void (s.contacts = []), CONTACT_ACTIONS],
    ["offer_full", (s) => void (s.offers[0]!.capacity = "exhausted"), ["invite_offer_1"]],
    ["offer_full", (s) => void (s.offers[2]!.capacity = "no_limit_set"), []],
    ["offer_full", (s) => void (s.offers[0]!.capacity = "no_limit_set"), ["invite_offer_1"]],
    ["offer_full", (s) => void (s.offers[2]!.capacity = "exhausted"), ["offer_offer_5"]],
    ["offer_not_in_force", (s) => void (s.offers[2]!.inForce = false), ["offer_offer_5"]],
    ["icp_offer_mismatch", () => {}, ["invite_offer_6"]],
    ["icp_offer_mismatch", (s) => void (s.icp.key = "icp2"), ["invite_offer_1"]],
    ["offer_not_routed", (s) => void (s.offers[0]!.routed = false), ["invite_offer_1"]],
    [
      "sql_not_met",
      (s) => {
        s.qualification.sqlMet = false;
        s.qualification.scopeRequested = true;
      },
      ["prepare_paid_scope"],
    ],
    ["nothing_to_alert", (s) => void (s.qualification.sqlMet = false), ["alert_service_lead"]],
    [
      "no_qualification",
      (s) => {
        s.qualification.open = false;
        s.workshops.held = 0;
      },
      ["schedule_call", "request_qualification_info", "prepare_brief"],
    ],
    [
      "nothing_to_suppress",
      (s) => void s.contacts.forEach((c) => (c.pendingOptOut = false)),
      ["suppress_contact"],
    ],
    [
      "already_disqualified",
      (s) => void (s.qualification.latestOutcome = "defer"),
      ["disqualify_or_defer"],
    ],
    [
      "already_disqualified",
      (s) => void (s.qualification.latestOutcome = "not_qualified"),
      ["disqualify_or_defer"],
    ],
  ];
  it.each(cases)("%s", (rule, patch, expected) => {
    const r = run(permissive(patch));
    expect(by(r, rule).sort()).toEqual([...expected].sort());
    for (const a of expected) expect(r.allowed).not.toContain(a);
  });
  it("low_confidence removes everything but research, verify, enrich and do nothing", () => {
    const r = allowedActions(permissive(), R, "low");
    expect(by(r, "low_confidence").sort()).toEqual(except(LOW_CONFIDENCE_ACTIONS).sort());
    expect(r.allowed).toEqual([
      "do_nothing",
      "research_account",
      "verify_icp",
      "enrich_stakeholder",
    ]);
  });
});

describe("near misses keep the actions", () => {
  it.each([
    [
      "a weak fit is not excluded",
      (s: IntentState): void => {
        s.icp.fit = "possible";
      },
      "icp_excluded",
    ],
    [
      "one contactable contact is enough",
      (s: IntentState) => {
        s.contacts[0]!.contactable = false;
        s.contacts[0]!.blockedBy = "suppressed";
      },
      "target_not_contactable",
    ],
    [
      "an open scope request allows the alert",
      (s: IntentState) => {
        s.qualification.sqlMet = false;
        s.qualification.scopeRequested = true;
      },
      "nothing_to_alert",
    ],
    [
      "a held workshop allows the call",
      (s: IntentState) => {
        s.qualification.open = false;
        s.workshops.held = 1;
      },
      "no_qualification",
    ],
    [
      "a qualified outcome keeps disqualify",
      (s: IntentState): void => {
        s.qualification.latestOutcome = "qualified";
      },
      "already_disqualified",
    ],
  ] as const)("%s", (_name, patch, rule) => {
    expect(by(run(permissive(patch)), rule)).toEqual([]);
  });
  it("medium confidence and a met SQL rule pass the gate", () => {
    const r = allowedActions(permissive(), R, "medium");
    expect(by(r, "low_confidence")).toEqual([]);
    expect(r.allowed).toContain("prepare_paid_scope");
  });
});

describe("the synthetic accounts and Scenario G", () => {
  it("summitcare-health allows only research, verify, enrich and do nothing", () => {
    expect(run(state("summitcare-health")).allowed).toEqual([
      "do_nothing",
      "research_account",
      "verify_icp",
      "enrich_stakeholder",
    ]);
  });
  it("helixbio allows only do nothing; no offer, call or outreach", () => {
    const r = run(state("helixbio"));
    expect(r.allowed).toEqual(["do_nothing"]);
    expect(firstRule(r, "invite_offer_1")).toBe("icp_excluded");
    expect(firstRule(r, "research_account")).toBe("icp_excluded");
  });
  it("northvale-hie allows Offer 1 and not Offer 6", () => {
    const r = run(state("northvale-hie"));
    expect(r.allowed).toEqual([
      "do_nothing",
      "research_account",
      "verify_icp",
      "enrich_stakeholder",
      "request_artifact",
      "invite_offer_1",
      "offer_offer_5",
      "disqualify_or_defer",
    ]);
    expect(firstRule(r, "invite_offer_6")).toBe("icp_offer_mismatch");
    expect(firstRule(r, "prepare_paid_scope")).toBe("sql_not_met");
  });
  it("Scenario G: a full Offer 6 is removed by offer_full", () => {
    expect(run(state("riverbend-health")).allowed).toContain("invite_offer_6");
    const r = run(state("scenario-g-offer6-full"));
    expect(r.allowed).not.toContain("invite_offer_6");
    expect(firstRule(r, "invite_offer_6")).toBe("offer_full");
    expect(r.removed.find((x) => x.action === "invite_offer_6")!.facts).toContain(
      "capacity=exhausted",
    );
  });
  it("Offer 5 (a download) is not removed for having no limit, only when full", () => {
    const r = run(state("northvale-hie", (s) => void (s.offers[2]!.capacity = "no_limit_set")));
    expect(r.allowed).toContain("offer_offer_5");
  });
  it("an offer with no limit set is removed by offer_full and says so", () => {
    const r = run(state("offer6-no-limit"));
    expect(firstRule(r, "invite_offer_6")).toBe("offer_full");
    expect(r.removed.find((x) => x.action === "invite_offer_6")!.facts).toContain(
      "capacity=no_limit_set",
    );
  });
  it("a suppressed contact removes the contact actions; account-level actions remain", () => {
    const r = run(state("suppressed-contact"));
    for (const a of CONTACT_ACTIONS) expect(firstRule(r, a)).toBe("target_not_contactable");
    expect(r.allowed).toContain("prepare_brief");
    expect(r.removed.find((x) => x.action === "schedule_call")!.facts).toEqual([
      "contact:c-nv-1=suppressed",
    ]);
  });
  it("a medtech account on hold is removed like an excluded one, with the fact on hold", () => {
    const r = run(state("medtech-on-hold"));
    expect(firstRule(r, "invite_offer_6")).toBe("icp_excluded");
    expect(r.removed.find((x) => x.action === "invite_offer_6")!.facts).toEqual(["fit=on_hold"]);
  });
  it("an account fitting both ICPs follows the routed key (feature 006 precedence)", () => {
    const r = run(state("both-icps"));
    expect(r.allowed).toContain("invite_offer_1");
    expect(firstRule(r, "invite_offer_6")).toBe("icp_offer_mismatch");
  });
  it("a pending opt-out allows suppress contact when confidence allows", () => {
    expect(run(state("pending-opt-out")).allowed).toContain("suppress_contact");
    expect(firstRule(run(state("northvale-hie")), "suppress_contact")).toBe("nothing_to_suppress");
  });
});

describe("properties", () => {
  const states = [
    ...FIXTURE_NAMES.map((n) => state(n)),
    ...[...mutations(7, 300)].map((m) => permissive(m)),
  ];
  it("always allows do nothing", () => {
    for (const s of states) expect(run(s).allowed).toContain("do_nothing");
  });
  it("lists all 15 actions exactly once", () => {
    for (const s of states) {
      const r = run(s);
      expect([...r.allowed, ...r.removed.map((x) => x.action)].sort()).toEqual(
        [...NBA_ACTIONS].sort(),
      );
    }
  });
  it("is identical on repeat", () => {
    for (const s of states) expect(run(structuredClone(s))).toEqual(run(s));
  });
  it("never allows a contact action without a contactable contact", () => {
    for (const s of states) {
      const r = run(s);
      if (s.accountSuppressed || !s.contacts.some((c) => c.contactable)) {
        for (const a of CONTACT_ACTIONS) expect(r.allowed).not.toContain(a);
      }
    }
  });
  it("never allows a full offer, nor a session offer without confirmed room", () => {
    for (const s of states) {
      const r = run(s);
      for (const o of s.offers) {
        const download = R.noCapacityNeeded.includes(o.offerKey);
        if (o.capacity === "exhausted" || (o.capacity !== "room" && !download))
          expect(r.allowed).not.toContain(o.action);
      }
    }
  });
});
