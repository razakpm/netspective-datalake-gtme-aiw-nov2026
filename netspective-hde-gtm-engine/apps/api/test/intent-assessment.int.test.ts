import { currentPhraseList } from "../src/modules/claims/index.js";
import { guardValue, INTENT_DIMENSIONS, lintText } from "@gtm/domain";
import { describe, expect, it } from "vitest";
import { recordEngagement } from "../src/modules/engagement/index.js";
import { buildIntentHarness } from "../test-support/intent-harness.js";
import { resolves } from "../test-support/intent-refs.js";

// Feature 011 task T018 (quickstart V1 to V5): the rule-built assessment over the real records.
type Dim = { value: string; status: string; refs: { kind: string; id: string }[] };
const dims = (r: { assessment: { dimensions: Record<string, unknown> } | null }) =>
  r.assessment!.dimensions as Record<string, Dim>;

describe("the intent assessment", () => {
  it("V1: northvale-hie fills every dimension from its records, with references and statuses", async () => {
    const h = buildIntentHarness();
    const { o, h: hyp, s } = h.northvale();
    const r = await h.evaluated(o.id);
    const d = dims(r);
    expect(Object.keys(d).sort()).toEqual([...INTENT_DIMENSIONS].sort());
    expect(d["icp_fit"]).toMatchObject({
      value: "strong (icp1)",
      status: "derived_interpretation",
    });
    expect(d["external_evidence"]!.refs).toEqual([{ kind: "signal", id: s }]);
    expect(d["problem_category"]!.refs).toContainEqual({ kind: "hypothesis", id: hyp });
    expect(d["economic_buyer"]).toMatchObject({ value: "unknown", status: "unknown" });
    expect(d["funding"]).toMatchObject({ value: "unknown", status: "unknown" });
    expect(r.assessment).toMatchObject({
      confidence: "medium",
      buyingStage: "problem_suspected",
      versionNo: 1,
    });
    for (const dim of Object.values(d))
      for (const ref of dim.refs) expect(resolves(h.db, ref), JSON.stringify(ref)).toBe(true);
  });

  it("V2: summitcare-health has no buyer-confirmed pain and a low band", async () => {
    const h = buildIntentHarness();
    const { o } = h.summitcare();
    const r = await h.evaluated(o.id);
    expect(dims(r)["buyer_confirmed_pain"]).toMatchObject({
      value: "none",
      status: "unknown",
      refs: [],
    });
    expect(dims(r)["problem_category"]!.status).toBe("unknown");
    expect(r.assessment!.confidence).toBe("low");
  });

  it("V3: helixbio is excluded and not a target", async () => {
    const h = buildIntentHarness();
    const { o } = h.helixbio();
    const r = await h.evaluated(o.id);
    expect(dims(r)["icp_fit"]!.value).toMatch(/^excluded/);
    expect(r.assessment!.buyingStage).toBe("not_a_target");
  });

  it("V4: engagement is listed as first-party engagement, never as pain or a stage", async () => {
    const h = buildIntentHarness();
    const { o, c } = h.summitcare();
    h.db.transaction((tx) => {
      for (const kind of ["downloaded", "opened", "clicked"] as const)
        recordEngagement(
          tx,
          {
            accountId: o.id,
            contactId: c.id,
            kind,
            sourceType: "outbox",
            sourceRef: `e-${kind}`,
            occurredAt: h.now().toISOString(),
          },
          h.now,
        );
    });
    const r = await h.evaluated(o.id);
    expect(dims(r)["first_party_engagement"]!.status).toBe("observed");
    expect(dims(r)["first_party_engagement"]!.refs.length).toBeGreaterThan(0);
    expect(dims(r)["buyer_confirmed_pain"]!.status).toBe("unknown");
    expect(r.assessment!.buyingStage).toBe("no_signal");
    expect(r.assessment!.confidence).toBe("low");
  });

  it("V5: an assistant's hypothesis never sets the economic buyer", async () => {
    const h = buildIntentHarness();
    const { o } = h.northvale();
    h.hypothesis(o.id, "data_quality", { status: "strengthening", band: "high" });
    const r = await h.evaluated(o.id);
    expect(dims(r)["economic_buyer"]!.status).toBe("unknown");
    expect(dims(r)["funding"]!.status).toBe("unknown");
  });

  it("keeps every version, records the rules and inputs, and publishes and audits each", async () => {
    const h = buildIntentHarness();
    const { o } = h.northvale();
    await h.evaluate(o.id);
    await h.evaluate(o.id);
    const rows = h.db.raw
      .prepare(
        "SELECT version_no, rules_version, inputs_hash, trigger FROM intent_assessment WHERE account_id = ? ORDER BY version_no",
      )
      .all(o.id) as {
      version_no: number;
      rules_version: string;
      inputs_hash: string;
      trigger: string;
    }[];
    expect(rows.map((x) => x.version_no)).toEqual([1, 2]);
    expect(rows[0]).toMatchObject({ rules_version: "intent-rules-1", trigger: "request" });
    expect(rows[0]!.inputs_hash).toBe(rows[1]!.inputs_hash);
    expect(() => h.db.raw.prepare("UPDATE intent_assessment SET score = 1").run()).toThrow(
      /never changes/,
    );
    expect(h.outbox("intent.assessed")).toHaveLength(2);
    expect(Object.keys(h.outbox("intent.assessed")[0]!).sort()).toEqual([
      "account_id",
      "assessment_id",
      "buying_stage",
      "confidence",
    ]);
    expect(h.audit("intent.assess")).toHaveLength(2);
  });

  it("writes a short rationale with no restricted claim or patient-like text", async () => {
    const h = buildIntentHarness();
    for (const id of [h.northvale().o.id, h.summitcare().o.id, h.helixbio().o.id]) {
      const r = await h.evaluated(id);
      const rationale = r.assessment!.rationale;
      expect(rationale.length).toBeLessThanOrEqual(600);
      expect(guardValue({ rationale }).decision).toBe("allow");
      expect(lintText(rationale, { rules: currentPhraseList(h.db.raw).rules })).toEqual([]);
    }
  });

  it("refuses an unknown account", async () => {
    const h = buildIntentHarness();
    await expect(h.evaluate("acc-missing")).rejects.toThrow(/account_not_found/);
  });
});
