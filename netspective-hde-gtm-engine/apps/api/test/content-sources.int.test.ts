import { describe, expect, it } from "vitest";
import { accountFacts } from "../src/modules/accounts/index.js";
import { hypothesisForContent } from "../src/modules/hypotheses/index.js";
import { currentFit } from "../src/modules/icp/index.js";
import { capacityOf, latestRecommendation } from "../src/modules/offers/index.js";
import { signalsByIds } from "../src/modules/signals/index.js";
import { buildOffersHarness, type OffersHarness } from "../test-support/offers-harness.js";

// Feature 009 task T014 (research R-01): the read-only exports content and campaigns use. Each reads only,
// checks no permission and changes nothing. Synthetic data only.

function signal(
  h: OffersHarness,
  id: string,
  accountId: string,
  over: { review?: string; freshUntil?: string; type?: string } = {},
) {
  const at = h.now().toISOString();
  h.db.raw
    .prepare(
      `INSERT INTO signal (id, account_id, type_key, taxonomy_version, source_id, source_ref, source_ref_normalised,
         observation, observed_at, collected_at, reliability, extraction_method, extraction_confidence,
         evidence_status, review_status, freshness_days, fresh_until, retention_policy, retain_until,
         sensitivity, content_fingerprint, created_by_type, created_at, updated_at)
       VALUES (?,?,?,1,'default-source-official_publication','ref','ref','A synthetic observation.',?,?,'high','manual','high',
         'observed',?,180,?,'business_record','2030-01-01T00:00:00.000Z','public',?,'human',?,?)`,
    )
    .run(
      id,
      accountId,
      over.type ?? "implementation_guide_change",
      at,
      at,
      over.review ?? "approved",
      over.freshUntil ?? "2027-06-01T00:00:00.000Z",
      `fp-${id}`,
      at,
      at,
    );
}
const link = (h: OffersHarness, hypothesisId: string, signalId: string, role: string) =>
  h.db.raw
    .prepare(
      "INSERT INTO hypothesis_evidence (id, hypothesis_id, signal_id, role, linked_by_type, linked_at) VALUES (?,?,?,?, 'human', ?)",
    )
    .run(`${hypothesisId}-${signalId}`, hypothesisId, signalId, role, h.now().toISOString());

const snapshot = (h: OffersHarness) =>
  (h.db.raw.prepare("SELECT count(*) n FROM audit_event").get() as { n: number }).n;

describe("read-only exports for content and campaigns", () => {
  it("reads a hypothesis with its evidence, current and contradicting, and staleness", () => {
    const h = buildOffersHarness();
    const o = h.org("northvale");
    const id = h.hypothesis(o.id, "onboarding_friction", { status: "validated" });
    signal(h, "s1", o.id);
    signal(h, "s2", o.id, { freshUntil: "2026-01-01T00:00:00.000Z" });
    signal(h, "s3", o.id);
    link(h, id, "s1", "supporting");
    link(h, id, "s2", "supporting");
    link(h, id, "s3", "contradictory");
    const before = snapshot(h);
    const view = h.db.transaction((tx) => hypothesisForContent(tx, id, h.now()));
    expect(view).toMatchObject({
      id,
      accountId: o.id,
      category: "onboarding_friction",
      status: "validated",
      effectiveStatus: "validated",
      stale: false,
      supportingSignalIds: ["s1", "s2"],
      currentSupportingSignalIds: ["s1"],
      contradictingSignalIds: ["s3"],
    });
    h.advanceDays(400);
    const later = h.db.transaction((tx) => hypothesisForContent(tx, id, h.now()));
    expect(later?.stale).toBe(true);
    expect(later?.currentSupportingSignalIds).toEqual([]);
    expect(later?.effectiveStatus).toBe("validated");
    h.setHypothesisStatus(id, "untested");
    expect(h.db.transaction((tx) => hypothesisForContent(tx, id, h.now()))?.effectiveStatus).toBe(
      "stale",
    );
    expect(h.db.transaction((tx) => hypothesisForContent(tx, "nope", h.now()))).toBeNull();
    expect(snapshot(h)).toBe(before);
  });

  it("reads signals by id with approved and current flags", () => {
    const h = buildOffersHarness();
    const o = h.org("northvale");
    signal(h, "a", o.id);
    signal(h, "b", o.id, { review: "pending" });
    signal(h, "c", o.id, { freshUntil: "2026-01-01T00:00:00.000Z" });
    const rows = h.db.transaction((tx) => signalsByIds(tx, ["a", "b", "c", "missing"], h.now()));
    expect(rows.map((r) => [r.id, r.approved, r.current, r.typeKey])).toEqual([
      ["a", true, true, "implementation_guide_change"],
      ["b", false, false, "implementation_guide_change"],
      ["c", true, false, "implementation_guide_change"],
    ]);
    expect(h.db.transaction((tx) => signalsByIds(tx, [], h.now()))).toEqual([]);
  });

  it("reads the current ICP fit", () => {
    const h = buildOffersHarness();
    const o = h.org("northvale");
    const x = h.org("helixbio");
    const fit = h.db.transaction((tx) => currentFit(tx, o.id));
    expect(fit.icp).not.toBeNull();
    expect(h.db.transaction((tx) => currentFit(tx, x.id)).fit).toBe("excluded");
  });

  it("reads an offer's capacity and the latest recommendation", () => {
    const h = buildOffersHarness();
    const o = h.org("northvale");
    const cap = h.db.transaction((tx) => capacityOf(tx, h.offerId(1), h.now(), "America/New_York"));
    expect(cap.offerId).toBe(h.offerId(1));
    expect(h.db.transaction((tx) => latestRecommendation(tx, o.id, null))).toBeNull();
  });

  it("reads account facts: name, country and suppression", () => {
    const h = buildOffersHarness();
    const o = h.org("northvale");
    expect(h.db.transaction((tx) => accountFacts(tx, o.id))).toEqual({
      id: o.id,
      name: "Northvale HIE",
      country: null,
      suppressed: false,
    });
    h.db.raw.prepare("UPDATE account SET country = 'US' WHERE id = ?").run(o.id);
    h.suppression.add(h.actor("admin"), {
      scope: "account",
      accountId: o.id,
      reason: "Asked us to stop",
    });
    expect(h.db.transaction((tx) => accountFacts(tx, o.id))).toMatchObject({
      country: "US",
      suppressed: true,
    });
    expect(h.db.transaction((tx) => accountFacts(tx, "missing"))).toBeNull();
  });
});
