import { describe, expect, it } from "vitest";
import {
  applyFactChange,
  needsReview,
  type EvidenceInfo,
  type FactChange,
  type FactSnapshot,
} from "../../src/qualification/facts.js";

// Task T024: table tests for the fact change rules (spec FR-002 to FR-009).
const note = (id = "e1", over: Partial<EvidenceInfo> = {}): EvidenceInfo => ({
  id,
  buyerStatement: false,
  flagged: false,
  removed: false,
  contradicted: false,
  ...over,
});
const buyer = (id = "eb"): EvidenceInfo => note(id, { buyerStatement: true });
const unknownFact: FactSnapshot = {
  status: "unknown",
  value: null,
  source: null,
  occurredOn: null,
  versionNo: 1,
  lockNo: 1,
};
const confirmedBuyer: FactSnapshot = {
  status: "confirmed",
  value: { name: "Pat Example", role: "Chief data officer" },
  source: "call",
  occurredOn: "2026-12-02",
  versionNo: 2,
  lockNo: 2,
};
const base = (over: Partial<FactChange>): FactChange => ({
  action: "record",
  dimension: "impact",
  current: unknownFact,
  lockNo: 1,
  evidence: [],
  sessionDate: "2026-12-01",
  today: "2026-12-03",
  ...over,
});
const codesOf = (change: FactChange) => {
  const r = applyFactChange(change);
  return r.ok ? [] : r.codes;
};
const person = { name: "Pat Example", role: "Chief data officer" };

describe("record", () => {
  it("accepts a hypothesis with a value, a basis and one piece of evidence", () => {
    const r = applyFactChange(
      base({
        status: "hypothesised",
        value: { text: "Onboarding takes weeks" },
        basis: "Said in the workshop",
        evidence: [note()],
      }),
    );
    expect(r).toMatchObject({
      ok: true,
      next: { status: "hypothesised", versionNo: 2, resetByValueChange: false },
    });
  });
  it("needs a basis and evidence for a hypothesis, and a value", () => {
    const hypo = { status: "hypothesised" as const, value: { text: "Onboarding takes weeks" } };
    expect(codesOf(base({ ...hypo, evidence: [note()], changeReason: "x1x" }))).toContain(
      "basis_required",
    );
    expect(codesOf(base({ ...hypo, basis: "Said in the workshop" }))).toContain(
      "evidence_required",
    );
    expect(
      codesOf(base({ status: "hypothesised", basis: "Said so", evidence: [note()] })),
    ).toContain("value_required");
  });
  it("keeps an unknown fact without a value", () => {
    expect(applyFactChange(base({ status: "unknown" })).ok).toBe(true);
    expect(codesOf(base({ status: "unknown", value: { text: "abc" } }))).toContain(
      "value_not_allowed",
    );
  });
  it("refuses confirmed through record", () => {
    expect(codesOf(base({ status: "confirmed" }))).toEqual(["use_confirm"]);
  });
  it("allows none for the funding path only, on the same evidence as confirmed", () => {
    expect(codesOf(base({ status: "none" }))).toContain("none_funding_path_only");
    const none = base({
      dimension: "funding_path",
      status: "none",
      source: "call",
      occurredOn: "2026-12-02",
    });
    expect(codesOf(none)).toContain("evidence_required");
    expect(codesOf({ ...none, evidence: [note()] })).toContain("buyer_statement_required");
    expect(applyFactChange({ ...none, evidence: [buyer()] }).ok).toBe(true);
  });
  it("refuses a stale lock", () => {
    expect(codesOf(base({ status: "unknown", lockNo: 5 }))).toEqual(["stale_version"]);
  });
  it("needs a reason when it replaces something a person recorded", () => {
    const next = base({ status: "unknown", current: confirmedBuyer, lockNo: 2 });
    expect(codesOf(next)).toContain("change_reason_required");
    expect(applyFactChange({ ...next, changeReason: "Buyer left" }).ok).toBe(true);
  });
  it("returns a confirmed fact to hypothesised when its value changes", () => {
    const r = applyFactChange(
      base({
        dimension: "economic_buyer",
        status: "hypothesised",
        current: confirmedBuyer,
        lockNo: 2,
        value: { name: "Sam Example", role: "Chief financial officer" },
        basis: "Named on the call",
        evidence: [note()],
        changeReason: "A different buyer was named",
      }),
    );
    expect(r).toMatchObject({
      ok: true,
      next: { status: "hypothesised", versionNo: 3, resetByValueChange: true },
    });
  });
});

describe("confirm", () => {
  const confirm = (over: Partial<FactChange> = {}): FactChange =>
    base({
      action: "confirm",
      dimension: "economic_buyer",
      source: "call",
      occurredOn: "2026-12-02",
      value: person,
      evidence: [buyer()],
      ...over,
    });
  it("accepts a named person on a buyer-side statement", () => {
    expect(applyFactChange(confirm())).toMatchObject({
      ok: true,
      next: { status: "confirmed", source: "call", occurredOn: "2026-12-02" },
    });
  });
  it("refuses with no source, no evidence, or only public evidence", () => {
    expect(codesOf(confirm({ source: undefined }))).toContain("source_required");
    expect(codesOf(confirm({ evidence: [] }))).toContain("evidence_required");
    expect(codesOf(confirm({ evidence: [note("pub")] }))).toEqual(["buyer_statement_required"]);
  });
  it("needs the buyer statement for the five rule-bearing dimensions only", () => {
    for (const dimension of ["economic_buyer", "owner", "budget_owner"] as const) {
      expect(codesOf(confirm({ dimension, evidence: [note()] }))).toContain(
        "buyer_statement_required",
      );
    }
    expect(
      codesOf(
        confirm({
          dimension: "funding_path",
          value: { category: "grant" },
          evidence: [note()],
        }),
      ),
    ).toContain("buyer_statement_required");
    expect(
      codesOf(
        confirm({
          dimension: "problem",
          value: { problemStatementId: "p1" },
          evidence: [note()],
        }),
      ),
    ).toContain("buyer_statement_required");
    for (const dimension of ["champion", "urgency", "impact", "scope", "next_step"] as const) {
      const value = dimension === "champion" ? person : { text: "Plain text value" };
      expect(applyFactChange(confirm({ dimension, value, evidence: [note()] })).ok).toBe(true);
    }
  });
  it("needs a typed name and role for a person: a contact id or a title alone is not a person", () => {
    expect(codesOf(confirm({ value: { contactId: "c1" } }))).toContain("name_required");
    expect(codesOf(confirm({ value: { name: "Pat Example" } }))).toContain("name_required");
    expect(codesOf(confirm({ value: { name: "P", role: "CFO" } }))).toContain("name_required");
    expect(applyFactChange(confirm({ value: { ...person, contactId: "c1" } })).ok).toBe(true);
    expect(codesOf(confirm({ value: undefined }))).toContain("value_required");
  });
  it("checks the date against the session date, the source and today", () => {
    expect(codesOf(confirm({ source: "workshop", occurredOn: "2026-12-02" }))).toContain(
      "date_invalid",
    );
    expect(applyFactChange(confirm({ source: "workshop", occurredOn: "2026-12-01" })).ok).toBe(
      true,
    );
    expect(codesOf(confirm({ occurredOn: "2026-11-30" }))).toContain("date_invalid");
    expect(codesOf(confirm({ occurredOn: "2026-12-04" }))).toContain("date_invalid");
    expect(codesOf(confirm({ occurredOn: undefined }))).toContain("date_invalid");
    expect(codesOf(confirm({ occurredOn: "yesterday" }))).toContain("date_invalid");
  });
  it("keeps confirmed when only evidence is added or the same value is confirmed again", () => {
    const again = confirm({
      current: confirmedBuyer,
      lockNo: 2,
      value: undefined,
      changeReason: "More evidence",
    });
    expect(applyFactChange(again)).toMatchObject({
      ok: true,
      next: { status: "confirmed", versionNo: 3, resetByValueChange: false, value: person },
    });
  });
  it("confirms a new value on new evidence directly", () => {
    const r = applyFactChange(
      confirm({
        current: confirmedBuyer,
        lockNo: 2,
        value: { name: "Sam Example", role: "Chief financial officer" },
        changeReason: "A different buyer was named",
      }),
    );
    expect(r).toMatchObject({ ok: true, next: { status: "confirmed", versionNo: 3 } });
  });
  it("refuses a stale lock", () => {
    expect(codesOf(confirm({ lockNo: 9 }))).toEqual(["stale_version"]);
  });
});

describe("needsReview", () => {
  it("is true when any linked evidence is flagged, removed or contradicted, and never changes a status", () => {
    expect(needsReview([note()])).toBe(false);
    expect(needsReview([note(), note("f", { flagged: true })])).toBe(true);
    expect(needsReview([note("r", { removed: true })])).toBe(true);
    expect(needsReview([note("c", { contradicted: true })])).toBe(true);
    expect(needsReview([])).toBe(false);
  });
});

describe("an inferred role", () => {
  it("is accepted on a person and refused without a typed name and role", () => {
    const base = {
      action: "confirm" as const,
      dimension: "economic_buyer" as const,
      current: unknownFact,
      lockNo: 1,
      source: "call" as const,
      occurredOn: "2026-12-02",
      evidence: [buyer()],
      sessionDate: "2026-12-01",
      today: "2026-12-03",
    };
    expect(
      applyFactChange({ ...base, value: { ...person, inferredRole: "Likely the buyer" } }).ok,
    ).toBe(true);
    expect(codesOf({ ...base, value: { inferredRole: "Likely the buyer" } })).toContain(
      "name_required",
    );
    expect(codesOf({ ...base, value: { ...person, inferredRole: "x" } })).toContain(
      "name_required",
    );
  });
});
