#!/usr/bin/env node
// Generates the acceptance matrices (feature 014) from the owning specs' stated behaviour. The expected
// values here are written from the specs' rules (precedence, conditions, periods), NOT by calling the
// product code, so the matrices test the product against the specs. Rerun after a deliberate spec change:
//   node tools/acceptance-matrices.mjs
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "tests", "acceptance", "matrices");

function cross(dimensions) {
  let out = [{}];
  for (const [name, values] of Object.entries(dimensions)) {
    out = out.flatMap((p) => values.map((v) => ({ ...p, [name]: v })));
  }
  return out;
}
const write = (name, owner, dimensions, expectOf, extra = {}) => {
  const rows = cross(dimensions).map((values) => ({ values, ...expectOf(values) }));
  writeFileSync(
    join(OUT, `${name}.json`),
    JSON.stringify({ name, owner, dimensions, ...extra, rows }) + "\n",
  );
  console.log(`${name}: ${rows.length} rows`);
};

// ---- suppression (feature 002 FR-044 slice built in 006; 009 enforces it) -------------------------------
// The latest record for the contact, then for the keyed email hash, then for the account decides; add and
// an erasure marker suppress, a later lift releases. Contact precedes hash precedes account.
const SUPPRESSING_CONTACT = ["add", "lift_then_add", "erase_marker"];
write(
  "suppression",
  { feature: "002", requirement: "FR-044" },
  {
    contact: ["none", "add", "add_then_lift", "lift_then_add", "erase_marker"],
    email_hash: ["none", "add", "add_then_lift"],
    account: ["none", "add", "add_then_lift"],
  },
  (v) => {
    if (SUPPRESSING_CONTACT.includes(v.contact))
      return { expect: "suppressed:contact", reason: "contact_record_holds" };
    if (v.email_hash === "add")
      return { expect: "suppressed:email_hash", reason: "email_hash_record_holds" };
    if (v.account === "add")
      return { expect: "suppressed:account", reason: "account_record_holds" };
    return { expect: "allowed", reason: "no_record_holds" };
  },
);

// ---- SQL rule (feature 008 FR-012 to FR-015; baseline rule set v1, open question #56) -------------------
const PERSON = ["met", "hypothesised", "unknown", "missing", "not_from_buyer", "unnamed"];
const FUNDING = [
  "met",
  "hypothesised",
  "unknown",
  "missing",
  "none_recorded",
  "not_in_session",
  "not_from_buyer",
];
const WHY_PERSON = {
  hypothesised: "unconfirmed",
  unknown: "missing",
  missing: "missing",
  not_from_buyer: "not_from_buyer",
  unnamed: "missing",
};
const WHY_FUNDING = {
  hypothesised: "unconfirmed",
  unknown: "missing",
  missing: "missing",
  none_recorded: "none_recorded",
  not_in_session: "not_in_session",
  not_from_buyer: "not_from_buyer",
};
const sql = (conditions) => (v) => {
  const firstUnmet = conditions.find(([key]) => v[key] !== "met");
  if (!firstUnmet) return { expect: "sql_met", reason: "met" };
  const [key, table] = firstUnmet;
  return { expect: "not_met", reason: table[v[key]] };
};
write(
  "sql-rule-offer1",
  { feature: "008", requirement: "FR-012" },
  { economic_buyer: PERSON, funding_path: FUNDING },
  sql([
    ["economic_buyer", WHY_PERSON],
    ["funding_path", WHY_FUNDING],
  ]),
  { offerKey: "offer-1" },
);
write(
  "sql-rule-offer6",
  { feature: "008", requirement: "FR-012" },
  { pilot_owner: PERSON, economic_buyer: PERSON, budget_owner: PERSON },
  sql([
    ["pilot_owner", WHY_PERSON],
    ["economic_buyer", WHY_PERSON],
    ["budget_owner", WHY_PERSON],
  ]),
  { offerKey: "offer-6" },
);
write(
  "sql-rule-never",
  { feature: "008", requirement: "FR-014" },
  { offer: ["offer-5", "offer-without-rule"], facts: ["all_met", "none_recorded"] },
  (v) => ({
    expect: "never",
    reason: v.offer === "offer-5" ? "offer5_is_engagement_not_qualification" : "no_rule_for_offer",
  }),
);

// ---- routing (feature 006 FR-004 to FR-012; rule set v1, open question #51) -----------------------------
const TARGET_BY = (v) => {
  if (v.hypothesis === "onboarding_supported" && v.icp === "icp1")
    return ["O1", "icp1-onboarding-friction"];
  if (v.hypothesis === "pilot_supported" && v.icp === "icp2") return ["O6", "icp2-pilot-input"];
  if (v.trigger === "offer5_download" && v.icp === "icp1") return ["O1", "offer5-download-icp1"];
  if (v.trigger === "offer5_download" && v.icp === "icp2") return ["O6", "offer5-download-icp2"];
  return null;
};
write(
  "routing",
  { feature: "006", requirement: "FR-004" },
  {
    icp: ["icp1", "icp2", "none"],
    fit: ["strong", "possible", "weak", "excluded", "unknown"],
    trigger: ["operator", "offer5_download"],
    contact: ["ok", "suppressed", "consent_withheld", "suppressed_and_withheld"],
    hypothesis: ["none", "onboarding_supported", "pilot_supported"],
    capacity: ["room", "o1_exhausted", "o6_exhausted"],
  },
  (v) => {
    const reasons = [];
    if (v.fit === "excluded") reasons.push("account_excluded");
    else if (v.fit !== "strong" && v.fit !== "possible") reasons.push("fit_not_priority");
    if (v.contact === "suppressed" || v.contact === "suppressed_and_withheld")
      reasons.push("contact_suppressed");
    if (v.contact === "consent_withheld" || v.contact === "suppressed_and_withheld")
      reasons.push("no_communication_permission");
    if (reasons.length > 0) {
      const accountBlocked = v.fit !== "strong" && v.fit !== "possible";
      return {
        expect: accountBlocked && v.fit === "unknown" ? "research" : "no_action",
        reason: reasons.join(","),
      };
    }
    const target = TARGET_BY(v);
    if (target) {
      const full =
        (target[0] === "O1" && v.capacity === "o1_exhausted") ||
        (target[0] === "O6" && v.capacity === "o6_exhausted");
      if (!full) return { expect: `offer:${target[0]}`, reason: target[1] };
    }
    return { expect: "research", reason: "no-supported-hypothesis" };
  },
);

// ---- capacity (feature 005 FR-017 to FR-020) -------------------------------------------------------------
write(
  "capacity-state",
  { feature: "005", requirement: "FR-018" },
  { limit: ["none", "0", "3"], used: ["0", "2", "3", "4"] },
  (v) => {
    if (v.limit === "none") return { expect: "no_limit_set", reason: "never_claims_unlimited" };
    return Number(v.used) >= Number(v.limit)
      ? { expect: "exhausted", reason: "used_reaches_limit" }
      : { expect: "room", reason: "used_below_limit" };
  },
);
write(
  "capacity-period",
  { feature: "005", requirement: "FR-017" },
  {
    session_date: ["day_before_period", "first_day", "last_day", "first_day_of_next_period"],
    state: ["booked", "held", "no_show", "cancelled"],
  },
  (v) => {
    const inPeriod = v.session_date === "first_day" || v.session_date === "last_day";
    const counts = v.state !== "cancelled";
    if (!inPeriod) return { expect: "not_counted", reason: "outside_period" };
    return counts
      ? { expect: "counted", reason: "session_uses_capacity" }
      : { expect: "not_counted", reason: "cancelled_is_released" };
  },
  { period: { start: "2026-06-01", end: "2026-07-01" } },
);
write(
  "capacity-limit-history",
  { feature: "005", requirement: "FR-019" },
  { change: ["none", "raised", "lowered"], effective: ["past", "today", "future"] },
  (v) => {
    if (v.change === "none") return { expect: "3", reason: "only_limit_in_force" };
    if (v.effective === "future") return { expect: "3", reason: "change_not_yet_effective" };
    return { expect: v.change === "raised" ? "5" : "1", reason: "latest_effective_limit_applies" };
  },
);
