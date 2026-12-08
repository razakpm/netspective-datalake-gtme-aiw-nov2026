import { migrate, seedReference, SqliteDatabase } from "@gtm/db";
import {
  DEFAULT_ROUTING_CONFIG,
  OFFER_1,
  OFFER_5,
  OFFER_6,
  RULE_SET_V1,
  capacityState,
  evaluate,
  evaluateQualification,
  limitInForce,
  suppressionStatus,
  usageOf,
  type BookingState,
  type CapacityLimit,
  type EvalFact,
  type EvalFacts,
  type RoutingContext,
  type SuppressionRecordLike,
} from "@gtm/domain";
import { describe, expect, it } from "vitest";
import { checkMatrix, loadMatrix } from "../support/matrix.js";
import { owned } from "../support/owner.js";
import type { MatrixFile } from "../support/schemas.js";

// Decision matrices over the full input space (feature 014 US3, FR-016 to FR-018): suppression, SQL rule,
// routing and capacity, each evaluated with the real rule. Expected values come from the owning specs
// (tools/acceptance-matrices.mjs), not from the code under test. A mismatch names the matrix row.

type Row = MatrixFile["rows"][number];
const show = (r: Row) =>
  Object.entries(r.values)
    .map(([k, v]) => `${k}=${v}`)
    .join(" ");

/** Evaluate every row; fail once with the owner, the row and expected versus actual (first 10). */
function evaluateAll(
  matrix: MatrixFile,
  actualOf: (row: Row) => { expect: string; reason: string },
): void {
  const bad: string[] = [];
  for (const row of matrix.rows) {
    const got = actualOf(row);
    if (got.expect !== row.expect || got.reason !== row.reason) {
      bad.push(
        `[${matrix.owner.feature} ${matrix.owner.requirement}] ${matrix.name} row {${show(row)}}: expected ${row.expect}/${row.reason}, got ${got.expect}/${got.reason}`,
      );
    }
  }
  expect(
    bad.slice(0, 10).join("\n") + (bad.length > 10 ? `\n… ${bad.length - 10} more` : ""),
    `${bad.length} row(s) disagree`,
  ).toBe("");
}

const NAMES = [
  "suppression",
  "sql-rule-offer1",
  "sql-rule-offer6",
  "sql-rule-never",
  "routing",
  "capacity-state",
  "capacity-period",
  "capacity-limit-history",
] as const;

describe(owned({ feature: "014", requirement: "FR-017" }, "matrices are complete"), () => {
  it.each(NAMES)("%s lists every combination of its dimensions exactly once", (name) => {
    const m = loadMatrix(name);
    const result = checkMatrix(m);
    expect(result, `matrix ${name} is incomplete`).toEqual({
      missing: [],
      duplicated: [],
      unknown: [],
    });
    for (const row of m.rows) {
      expect(row.reason.length).toBeGreaterThan(0);
    }
  });
});

// ---- suppression -----------------------------------------------------------------------------------------
describe(owned({ feature: "002", requirement: "FR-044" }, "suppression matrix"), () => {
  const rec = (
    id: string,
    action: SuppressionRecordLike["action"],
    at: string,
    where: "contact" | "hash" | "account",
  ): SuppressionRecordLike => ({
    id,
    scope: where === "account" ? "account" : "contact",
    contactId: where === "contact" ? "c1" : null,
    accountId: where === "account" ? "a1" : null,
    emailHash: where === "hash" ? "h1" : null,
    action,
    recordedAt: at,
  });
  const series = (
    state: string,
    where: "contact" | "hash" | "account",
  ): SuppressionRecordLike[] => {
    const n = (s: string) => `${where}-${s}`;
    switch (state) {
      case "none":
        return [];
      case "add":
        return [rec(n("1"), "add", "2026-01-01T00:00:00Z", where)];
      case "add_then_lift":
        return [
          rec(n("1"), "add", "2026-01-01T00:00:00Z", where),
          rec(n("2"), "lift", "2026-01-02T00:00:00Z", where),
        ];
      case "lift_then_add":
        return [
          rec(n("1"), "lift", "2026-01-01T00:00:00Z", where),
          rec(n("2"), "add", "2026-01-02T00:00:00Z", where),
        ];
      case "erase_marker":
        return [rec(n("1"), "erase_marker", "2026-01-01T00:00:00Z", where)];
      default:
        throw new Error(`unknown state ${state}`);
    }
  };
  it("every combination gives its expected status and reason", () => {
    evaluateAll(loadMatrix("suppression"), (row) => {
      const records = [
        ...series(row.values.contact!, "contact"),
        ...series(row.values.email_hash!, "hash"),
        ...series(row.values.account!, "account"),
      ];
      const status = suppressionStatus(
        { contactId: "c1", accountId: "a1", emailHash: "h1" },
        records,
      );
      return status.suppressed
        ? { expect: `suppressed:${status.scope}`, reason: `${status.scope}_record_holds` }
        : { expect: "allowed", reason: "no_record_holds" };
    });
  });
  it("a subject with no identifiers is never suppressed by someone else's record", () => {
    const records = [rec("x", "add", "2026-01-01T00:00:00Z", "contact")];
    expect(
      suppressionStatus({ contactId: null, accountId: null, emailHash: null }, records),
    ).toEqual({ suppressed: false });
  });
});

// ---- SQL rule --------------------------------------------------------------------------------------------
describe(owned({ feature: "008", requirement: "FR-012" }, "SQL rule matrices"), () => {
  const db = new SqliteDatabase();
  migrate(db);
  db.transaction((tx) => seedReference(tx));
  const stored = db.raw
    .prepare(
      "SELECT version_no, content_json FROM sql_rule WHERE status = 'approved' ORDER BY version_no DESC LIMIT 1",
    )
    .get() as {
    version_no: number;
    content_json: string;
  };
  const rule = { versionNo: stored.version_no, content: JSON.parse(stored.content_json) };

  const fact = (over: Partial<EvalFact>): EvalFact => ({
    status: "confirmed",
    value: null,
    source: "workshop",
    versionNo: 1,
    buyerStatement: true,
    ...over,
  });
  const person = (state: string): EvalFact | undefined => {
    const named = { name: "Robin Example", role: "Data office lead" };
    switch (state) {
      case "met":
        return fact({ value: named });
      case "hypothesised":
        return fact({ status: "hypothesised", value: named, buyerStatement: false });
      case "unknown":
        return fact({ status: "unknown", value: null, buyerStatement: false });
      case "missing":
        return undefined;
      case "not_from_buyer":
        return fact({ value: named, buyerStatement: false });
      case "unnamed":
        return fact({ value: { name: "", role: "" } });
      default:
        throw new Error(`unknown state ${state}`);
    }
  };
  const funding = (state: string): EvalFact | undefined => {
    const cat = { category: "state_program_funds" as const };
    switch (state) {
      case "met":
        return fact({ value: cat });
      case "hypothesised":
        return fact({ status: "hypothesised", value: cat, buyerStatement: false });
      case "unknown":
        return fact({ status: "unknown", value: null, buyerStatement: false });
      case "missing":
        return undefined;
      case "none_recorded":
        return fact({ status: "none", value: null });
      case "not_in_session":
        return fact({ value: cat, source: "email" });
      case "not_from_buyer":
        return fact({ value: cat, buyerStatement: false });
      default:
        throw new Error(`unknown state ${state}`);
    }
  };
  const factsOf = (v: Record<string, string>): EvalFacts => {
    const out: EvalFacts = {};
    const set = (k: keyof EvalFacts, f: EvalFact | undefined) => {
      if (f) out[k] = f;
    };
    if (v.economic_buyer) set("economic_buyer", person(v.economic_buyer));
    if (v.pilot_owner) set("owner", person(v.pilot_owner));
    if (v.budget_owner) set("budget_owner", person(v.budget_owner));
    if (v.funding_path) set("funding_path", funding(v.funding_path));
    return out;
  };
  const outcome = (offerKey: string, facts: EvalFacts) => {
    const r = evaluateQualification(offerKey, facts, rule);
    const unmet = r.conditions.find((c) => !c.met);
    return r.never
      ? {
          expect: "never",
          reason:
            offerKey === "offer-5" ? "offer5_is_engagement_not_qualification" : "no_rule_for_offer",
        }
      : { expect: r.sqlMet ? "sql_met" : "not_met", reason: unmet ? unmet.why : "met" };
  };

  it("Offer 1: every combination of the economic buyer and the funding path", () => {
    evaluateAll(loadMatrix("sql-rule-offer1"), (row) => outcome("offer-1", factsOf(row.values)));
  });
  it("Offer 6: every combination of the pilot owner, the economic buyer and the budget owner", () => {
    evaluateAll(loadMatrix("sql-rule-offer6"), (row) => outcome("offer-6", factsOf(row.values)));
  });
  it("Offer 5 and an offer with no rule are never sales-qualified, whatever the facts say", () => {
    evaluateAll(loadMatrix("sql-rule-never"), (row) => {
      const facts: EvalFacts =
        row.values.facts === "all_met"
          ? {
              economic_buyer: person("met")!,
              owner: person("met")!,
              budget_owner: person("met")!,
              funding_path: funding("met")!,
            }
          : {};
      const r = evaluateQualification(row.values.offer!, facts, rule);
      expect(r.sqlMet).toBe(false);
      return outcome(row.values.offer!, facts);
    });
  });
  it("unknown is never treated as met, in any condition of any offer", () => {
    for (const offer of ["offer-1", "offer-6"]) {
      const r = evaluateQualification(
        offer,
        {
          economic_buyer: person("unknown")!,
          owner: person("unknown")!,
          budget_owner: person("unknown")!,
          funding_path: funding("unknown")!,
        },
        rule,
      );
      expect(r.sqlMet).toBe(false);
      expect(r.conditions.every((c) => !c.met)).toBe(true);
    }
  });
});

// ---- routing ---------------------------------------------------------------------------------------------
describe(owned({ feature: "006", requirement: "FR-004" }, "routing matrix"), () => {
  const keyOf: Record<string, string> = { [OFFER_1]: "O1", [OFFER_5]: "O5", [OFFER_6]: "O6" };
  const offer = (number: number, key: string, exhausted: boolean) => ({
    id: `offer-${number}`,
    key,
    number,
    available: true,
    capacity: exhausted ? ("exhausted" as const) : ("room" as const),
    effort: "30 minutes",
  });
  const hypothesis = (category: string) => ({
    id: "h1",
    category,
    capabilities: [] as string[],
    acceptance: "accepted" as const,
    effectiveStatus: "strengthening" as const,
    band: "medium" as const,
    currentSupportingSignals: 1,
  });
  const contextOf = (v: Record<string, string>): RoutingContext => ({
    trigger: v.trigger as RoutingContext["trigger"],
    account: {
      id: "acct-1",
      icp: v.icp === "none" ? null : (v.icp as "icp1" | "icp2"),
      fit: v.fit as RoutingContext["account"]["fit"],
    },
    contact: {
      id: "c-1",
      suppressed: v.contact === "suppressed" || v.contact === "suppressed_and_withheld",
      consent:
        v.contact === "consent_withheld" || v.contact === "suppressed_and_withheld"
          ? "not_given"
          : "given",
      permittedBasis: false,
      buyerRole: "integration_lead",
    },
    hypotheses:
      v.hypothesis === "onboarding_supported"
        ? [hypothesis("onboarding_friction")]
        : v.hypothesis === "pilot_supported"
          ? [hypothesis("pilot_input_quality")]
          : [],
    offers: [
      offer(1, OFFER_1, v.capacity === "o1_exhausted"),
      offer(5, OFFER_5, false),
      offer(6, OFFER_6, v.capacity === "o6_exhausted"),
    ],
    prior: { downloads: 0, sessionRequests: 0, acceptedOffers: 0 },
  });

  it("every combination gives its expected outcome and reason", () => {
    evaluateAll(loadMatrix("routing"), (row) => {
      const ev = evaluate(contextOf(row.values), RULE_SET_V1, 1, DEFAULT_ROUTING_CONFIG);
      const blocked = ev.excluded.some((e) => e.offerKey === "*");
      return {
        expect:
          ev.outcome === "offer" ? `offer:${keyOf[ev.offerKey ?? ""] ?? ev.offerKey}` : ev.outcome,
        reason: blocked ? ev.excluded.map((e) => e.code).join(",") : (ev.chosenRuleId ?? "none"),
      };
    });
  });

  it("an excluded or suppressed subject is never selected, and a full offer is never recommended", () => {
    for (const row of loadMatrix("routing").rows) {
      const ctx = contextOf(row.values);
      const ev = evaluate(ctx, RULE_SET_V1, 1, DEFAULT_ROUTING_CONFIG);
      const label = `{${show(row)}}`;
      if (
        ctx.account.fit === "excluded" ||
        ctx.account.fit === "weak" ||
        ctx.account.fit === "unknown" ||
        ctx.contact?.suppressed
      ) {
        expect(ev.outcome === "offer", `an ineligible subject got an offer ${label}`).toBe(false);
        expect(ev.offerKey, label).toBeNull();
        expect(ev.outreach.allowed, label).toBe(false);
      }
      if (ev.outcome === "offer") {
        const chosen = ctx.offers.find((o) => o.key === ev.offerKey)!;
        expect(chosen.capacity, `a full offer was recommended ${label}`).not.toBe("exhausted");
        expect(ev.outreach.allowed, label).toBe(true);
      }
    }
  });
});

// ---- capacity --------------------------------------------------------------------------------------------
describe(owned({ feature: "005", requirement: "FR-018" }, "capacity matrices"), () => {
  const usage = (used: number) => ({ used, booked: used, held: 0, noShow: 0, cancelled: 0 });
  it("capacity state: every limit against every usage", () => {
    evaluateAll(loadMatrix("capacity-state"), (row) => {
      const limit = row.values.limit === "none" ? null : Number(row.values.limit);
      const s = capacityState(limit, usage(Number(row.values.used)));
      return {
        expect: s.state,
        reason:
          s.state === "no_limit_set"
            ? "never_claims_unlimited"
            : s.state === "exhausted"
              ? "used_reaches_limit"
              : "used_below_limit",
      };
    });
  });
  it("period: a session counts only inside the period, and a cancelled one is released", () => {
    const m = loadMatrix("capacity-period");
    const date: Record<string, string> = {
      day_before_period: "2026-05-31",
      first_day: "2026-06-01",
      last_day: "2026-06-30",
      first_day_of_next_period: "2026-07-01",
    };
    evaluateAll(m, (row) => {
      const u = usageOf(
        [{ state: row.values.state as BookingState, sessionDate: date[row.values.session_date!]! }],
        m.period!,
      );
      const inPeriod =
        row.values.session_date === "first_day" || row.values.session_date === "last_day";
      return u.used > 0
        ? { expect: "counted", reason: "session_uses_capacity" }
        : { expect: "not_counted", reason: inPeriod ? "cancelled_is_released" : "outside_period" };
    });
  });
  it("limit history: the latest limit effective on the day applies, never a future one", () => {
    const base: CapacityLimit = {
      periodKind: "month",
      limitSessions: 3,
      effectiveFrom: "2026-01-01",
      setAt: "2026-01-01T00:00:00Z",
    };
    const when: Record<string, string> = {
      past: "2026-05-01",
      today: "2026-06-10",
      future: "2026-07-01",
    };
    evaluateAll(loadMatrix("capacity-limit-history"), (row) => {
      const history = [base];
      if (row.values.change !== "none") {
        history.push({
          ...base,
          limitSessions: row.values.change === "raised" ? 5 : 1,
          effectiveFrom: when[row.values.effective!]!,
          setAt: "2026-05-01T00:00:00Z",
        });
      }
      const inForce = limitInForce(history, "2026-06-10");
      const reason =
        row.values.change === "none"
          ? "only_limit_in_force"
          : row.values.effective === "future"
            ? "change_not_yet_effective"
            : "latest_effective_limit_applies";
      return { expect: String(inForce?.limitSessions), reason };
    });
  });
});
