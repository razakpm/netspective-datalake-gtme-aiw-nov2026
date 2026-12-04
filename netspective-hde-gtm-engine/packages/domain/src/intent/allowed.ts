import {
  ACTION_SPECS,
  CONTACT_ACTIONS,
  EXCLUDED_FIT_ACTIONS,
  LOW_CONFIDENCE_ACTIONS,
  NBA_ACTIONS,
  type ConfidenceBand,
  type NbaAction,
} from "./actions.js";
import { confidenceBand } from "./confidence.js";
import { activeRejection } from "./cooldown.js";
import type { IntentRules, RuleId } from "./rules.js";
import type { IntentState } from "./state.js";

// allowedActions (spec FR-010, FR-011, research R-05): which of the 15 actions are allowed for the account,
// and for each removed action the rule that removed it. Pure, versioned and exhaustively table-tested; it
// runs before any language model and nothing a model says changes it. The same state and rule version give
// the same answer on every run. "Do nothing" is never removed.

export interface Removal {
  action: NbaAction;
  /** The first rule (in `ruleOrder`) that removed it. */
  rule: RuleId;
  /** Every rule that would remove it, in order. */
  rules: RuleId[];
  /** Codes stating the facts behind the first rule (no names or text). */
  facts: string[];
}

export interface AllowedResult {
  rulesVersion: string;
  band: ConfidenceBand;
  /** Allowed actions in the canonical action order. */
  allowed: NbaAction[];
  removed: Removal[];
}

type Hit = { actions: readonly NbaAction[]; facts: string[] } | null;
type RuleFn = (s: IntentState, band: ConfidenceBand, rules: IntentRules) => Hit | Hit[];

const except = (keep: readonly NbaAction[]) => NBA_ACTIONS.filter((a) => !keep.includes(a));

function offerHits(
  s: IntentState,
  test: (o: IntentState["offers"][number]) => string | null,
): Hit[] {
  const hits: Hit[] = [];
  for (const action of ["invite_offer_1", "invite_offer_6", "offer_offer_5"] as const) {
    const offer = s.offers.find((o) => o.action === action);
    const spec = ACTION_SPECS[action];
    if (!offer) {
      hits.push({ actions: [action], facts: [`offer=${spec.offerKey}`, "offer=not_found"] });
      continue;
    }
    const fact = test(offer);
    if (fact) hits.push({ actions: [action], facts: [`offer=${offer.offerKey}`, fact] });
  }
  return hits;
}

const RULES: Record<RuleId, RuleFn> = {
  always_do_nothing: () => null,
  icp_excluded: (s) =>
    s.icp.fit === "excluded" || s.icp.onHold
      ? {
          actions: except(EXCLUDED_FIT_ACTIONS),
          facts: [s.icp.onHold ? "fit=on_hold" : "fit=excluded"],
        }
      : null,
  icp_unknown: (s) =>
    s.icp.fit === "unknown"
      ? { actions: except(LOW_CONFIDENCE_ACTIONS), facts: ["fit=unknown"] }
      : null,
  low_confidence: (_s, band) =>
    band === "low" ? { actions: except(LOW_CONFIDENCE_ACTIONS), facts: ["confidence=low"] } : null,
  target_not_contactable: (s) => {
    if (s.contacts.length === 0) return null;
    if (s.accountSuppressed) return { actions: CONTACT_ACTIONS, facts: ["account=suppressed"] };
    if (s.contacts.some((c) => c.contactable)) return null;
    return {
      actions: CONTACT_ACTIONS,
      facts: s.contacts.map((c) => `contact:${c.id}=${c.blockedBy ?? "not_contactable"}`),
    };
  },
  no_contact: (s) =>
    s.contacts.length === 0 ? { actions: CONTACT_ACTIONS, facts: ["contacts=0"] } : null,
  // Scenario G: a full offer, or one with no capacity limit set, is not offered (feature 005/006).
  offer_full: (s, _band, rules) =>
    offerHits(s, (o) =>
      o.capacity === "room" ||
      (o.capacity !== "exhausted" && rules.noCapacityNeeded.includes(o.offerKey))
        ? null
        : `capacity=${o.capacity}`,
    ),
  offer_not_in_force: (s) => offerHits(s, (o) => (o.inForce ? null : "offer=not_in_force")),
  icp_offer_mismatch: (s) => {
    const hits: Hit[] = [];
    if (s.icp.key !== "icp1")
      hits.push({ actions: ["invite_offer_1"], facts: [`icp=${s.icp.key ?? "none"}`] });
    if (s.icp.key !== "icp2")
      hits.push({ actions: ["invite_offer_6"], facts: [`icp=${s.icp.key ?? "none"}`] });
    return hits;
  },
  offer_not_routed: (s) => offerHits(s, (o) => (o.routed ? null : "routing=not_eligible")),
  sql_not_met: (s) =>
    s.qualification.sqlMet ? null : { actions: ["prepare_paid_scope"], facts: ["sql=not_met"] },
  nothing_to_alert: (s) =>
    s.qualification.sqlMet || s.qualification.scopeRequested
      ? null
      : { actions: ["alert_service_lead"], facts: ["sql=not_met", "scope_request=none"] },
  no_qualification: (s) =>
    s.qualification.open || s.workshops.held > 0
      ? null
      : {
          actions: ["request_qualification_info", "schedule_call", "prepare_brief"],
          facts: ["qualification=none", "workshops_held=0"],
        },
  nothing_to_suppress: (s) =>
    s.contacts.some((c) => c.pendingOptOut)
      ? null
      : { actions: ["suppress_contact"], facts: ["pending_opt_out=0"] },
  already_disqualified: (s) =>
    s.qualification.latestOutcome === "not_qualified" || s.qualification.latestOutcome === "defer"
      ? { actions: ["disqualify_or_defer"], facts: [`outcome=${s.qualification.latestOutcome}`] }
      : null,
  rejected_recently: (s, _band, rules) => {
    const hits: Hit[] = [];
    for (const action of NBA_ACTIONS) {
      const r = activeRejection(action, s, rules);
      if (r)
        hits.push({
          actions: [action],
          facts: [`rejected=${r.reasonCode}`, `rejected_at=${r.rejectedAt}`],
        });
    }
    return hits;
  },
};

export function allowedActions(
  state: IntentState,
  rules: IntentRules,
  band: ConfidenceBand = confidenceBand(state, rules).band,
): AllowedResult {
  const removed = new Map<NbaAction, Removal>();
  for (const ruleId of rules.ruleOrder) {
    const out = RULES[ruleId](state, band, rules);
    const hits = (Array.isArray(out) ? out : [out]).filter(
      (h): h is NonNullable<Hit> => h !== null,
    );
    for (const hit of hits) {
      for (const action of hit.actions) {
        if (action === "do_nothing") continue;
        const prior = removed.get(action);
        if (prior) {
          if (!prior.rules.includes(ruleId)) prior.rules.push(ruleId);
        } else {
          removed.set(action, { action, rule: ruleId, rules: [ruleId], facts: [...hit.facts] });
        }
      }
    }
  }
  return {
    rulesVersion: rules.version,
    band,
    allowed: NBA_ACTIONS.filter((a) => !removed.has(a)),
    removed: NBA_ACTIONS.filter((a) => removed.has(a)).map((a) => removed.get(a)!),
  };
}
