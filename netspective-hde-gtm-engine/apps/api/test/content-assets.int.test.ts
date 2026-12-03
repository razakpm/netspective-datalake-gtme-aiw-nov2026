import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import type { AssetView } from "../src/modules/content/index.js";
import { buildContentHarness, type ContentHarness } from "../test-support/content-harness.js";

// Feature 009 US2 and US3 (tasks T028, T035; quickstart V5 to V14): claim-reviewed content, checks on
// every save and read, review by someone else, and the drafting assistant.
async function problem(fn: () => unknown) {
  try {
    await fn();
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    return { status: e.status, codes: e.codes ?? [], detail: e.message };
  }
  throw new Error("expected a refusal");
}
const CLAIM_TEXT = "Sender onboarding often stalls at the rejection review step.";
function setup(options: Parameters<typeof buildContentHarness>[0] = {}) {
  const h = buildContentHarness(options);
  const ids = h.claims();
  const op = h.opportunity();
  const parts = (
    extra: Record<string, unknown>[] = [],
    personal: Record<string, unknown> = {},
  ) => ({
    core: [
      { id: "c1", kind: "substantive", text: "Rejection review is where onboarding slows." },
      { id: "c2", kind: "fact", text: CLAIM_TEXT, claimId: ids["onboarding-review"] },
      ...extra,
      { id: "c9", kind: "cta", text: "Would a working session on sender readiness help?" },
    ],
    persona: [],
    account: [],
    ...personal,
  });
  const asset = (p = parts()) =>
    h.assets.create(h.operator(), op.id, { title: "Onboarding note", parts: p });
  return { h, ids, op, parts, asset };
}
const latest = (a: AssetView) => a.versions.at(-1)!;

describe("content assets", () => {
  it("V5: creates by hand with checks returned, saves versions with reasons, refuses a stale lock", async () => {
    const { h, asset, parts } = setup();
    const a = asset();
    expect(a).toMatchObject({ currentVersionNo: 1, lockNo: 1, title: "Onboarding note" });
    expect(latest(a)).toMatchObject({
      reviewStatus: "needs_review",
      findings: [],
      source: "human",
    });
    expect(latest(a).reliesOnClaims).toEqual([{ claimId: expect.any(String), usable: true }]);
    expect(
      (await problem(() => h.assets.save(h.operator(), a.id, { parts: parts(), lockNo: 1 }))).codes,
    ).toEqual(["change_reason_required"]);
    const saved = h.assets.save(h.operator(), a.id, {
      parts: parts(),
      lockNo: 1,
      changeReason: "Tighter wording",
    });
    expect(saved.versions.map((v) => v.versionNo)).toEqual([1, 2]);
    expect(
      (
        await problem(() =>
          h.assets.save(h.operator(), a.id, { parts: parts(), lockNo: 1, changeReason: "Again" }),
        )
      ).codes,
    ).toEqual(["stale_version"]);
  });

  it("V6: refuses a fact that is not a claim word for word, and patient-like text, storing nothing", async () => {
    const { h, op, ids } = setup();
    const bad = {
      core: [
        { id: "c1", kind: "substantive", text: "Rejection review is where onboarding slows." },
        {
          id: "c2",
          kind: "fact",
          text: "Onboarding always stalls at review.",
          claimId: ids["onboarding-review"],
        },
      ],
      persona: [],
      account: [],
    };
    expect(
      (await problem(() => h.assets.create(h.operator(), op.id, { parts: bad }))).codes,
    ).toEqual(["fact_unsupported"]);
    const phi = {
      ...bad,
      core: [
        {
          id: "c1",
          kind: "substantive",
          text: "Patient: Jordan Testcase, MRN: 00123456, admitted for observation.",
        },
      ],
    };
    expect(
      (await problem(() => h.assets.create(h.operator(), op.id, { parts: phi }))).codes,
    ).toEqual(["phi_guard"]);
    expect(h.count("content_asset")).toBe(0);
  });

  it("V7: checkContent returns findings and stores nothing", () => {
    const { h, parts } = setup();
    const before = h.count("content_asset_version");
    const r = h.assets.check(h.reader(), {
      parts: parts([{ id: "c3", kind: "framing", text: "Our platform is SOC 2 compliant." }]),
      offerId: "offer-1",
    });
    expect(r.blocking).toBe(true);
    expect(r.findings.map((f) => [f.code, f.statementId])).toEqual([
      ["restricted_claim_uncovered", "c3"],
    ]);
    expect(h.count("content_asset_version")).toBe(before);
    expect(h.count("audit_event", "action LIKE 'content.check%' AND outcome = 'success'")).toBe(0);
  });

  it("V8: Scenario E is refused; an approved claim clears only its own statement", async () => {
    const { h, asset, parts } = setup();
    const a = asset(
      parts([
        { id: "c3", kind: "framing", text: "Our approach makes your data AI-ready in weeks." },
        { id: "c4", kind: "framing", text: "We back every engagement with an SLA." },
        { id: "c5", kind: "framing", text: "Our hosting provider holds a SOC 2 attestation." },
        {
          id: "c6",
          kind: "framing",
          text: "In a recent case study, an exchange cut onboarding time by a third.",
        },
      ]),
    );
    const f = latest(a).findings.map((x) => [x.code, x.statementId]);
    expect(f).toEqual([
      ["restricted_claim_uncovered", "c3"],
      ["restricted_claim_uncovered", "c4"],
      ["restricted_claim_uncovered", "c6"],
    ]);
    const p = await problem(() =>
      h.assets.review(h.approver(), latest(a).id, { decision: "approved" }),
    );
    expect(p.status).toBe(422);
    expect(p.codes).toEqual(["blocking_findings", "restricted_claim_uncovered"]);
  });

  it("V9: review needs content.approve, someone other than the author, and a reason to reject", async () => {
    const { h, asset } = setup();
    const a = asset();
    const vid = latest(a).id;
    expect(
      (await problem(() => h.assets.review(h.operator(), vid, { decision: "approved" }))).status,
    ).toBe(403);
    expect(
      (await problem(() => h.assets.review(h.ai(), vid, { decision: "approved" }))).status,
    ).toBe(403);
    const own = h.assets.create(h.admin(), a.opportunityId, {
      parts: (await Promise.resolve(latest(a))).parts,
    });
    expect(
      (await problem(() => h.assets.review(h.admin(), latest(own).id, { decision: "approved" })))
        .codes,
    ).toEqual(["approver_is_author"]);
    expect(
      (await problem(() => h.assets.review(h.approver(), vid, { decision: "rejected" }))).codes,
    ).toEqual(["reason_required"]);
    const r = h.assets.review(h.approver(), vid, { decision: "approved" });
    expect(r).toMatchObject({ decision: "approved", reviewerId: "marketing-1", findings: [] });
    expect(latest(h.assets.get(h.reader(), a.id)).reviewStatus).toBe("approved");
    expect(h.outboxOf("content.approved")).toEqual([
      { content_asset_id: a.id, version_no: 1, opportunity_id: a.opportunityId },
    ]);
  });

  it("V10: withdrawing a claim makes an approved version approval_lapsed and its findings show it", () => {
    const { h, asset, ids } = setup();
    const a = asset();
    h.assets.review(h.approver(), latest(a).id, { decision: "approved" });
    h.db.raw
      .prepare("UPDATE claim SET status = 'withdrawn' WHERE id = ?")
      .run(ids["onboarding-review"]!);
    const read = latest(h.assets.get(h.reader(), a.id));
    expect(read.reviewStatus).toBe("approval_lapsed");
    expect(read.findings.map((f) => f.code)).toEqual(["claim_not_usable"]);
    expect(h.assets.approvedVersion(h.db.raw, a.id, 1, h.now())).toBeNull();
  });

  it("V12-V14: personal lines keep their inputs; a failing line blocks review", async () => {
    const { h, asset, parts } = setup();
    const a = asset(
      parts([], {
        account: [
          {
            id: "a1",
            kind: "framing",
            text: "We noticed you visited our pricing page.",
            inputs: [{ kind: "role", ref: "integration_lead" }],
          },
        ],
        persona: [
          {
            id: "p1",
            kind: "framing",
            text: "Integration leads often own the rejection review.",
            inputs: [{ kind: "role", ref: "integration_lead" }],
          },
        ],
      }),
    );
    expect(latest(a).findings.map((f) => f.code)).toEqual(["tracked_behaviour"]);
    expect((a.versions[0]!.parts.persona[0]!.inputs ?? [])[0]).toEqual({
      kind: "role",
      ref: "integration_lead",
    });
    expect(
      (await problem(() => h.assets.review(h.approver(), latest(a).id, { decision: "approved" })))
        .codes,
    ).toContain("tracked_behaviour");
    expect(
      (
        await problem(() =>
          h.assets.create(h.operator(), a.opportunityId, {
            parts: parts([], { account: [{ id: "a1", kind: "framing", text: "Hello there." }] }),
          }),
        )
      ).status,
    ).toBe(400);
  });
});

describe("the content assistant", () => {
  const draft = (h: ContentHarness, opId: string, key: string) => {
    h.scriptModel(key, { opportunityId: opId, evidenceId: "ev" });
    return h.assistant.requestDraft(h.operator(), opId, {});
  };
  it("V11: drafts three parts with claim links, stored as an assistant version that needs review", async () => {
    const { h, op } = setup();
    const a = await draft(h, op.id, "valid");
    const v = latest(a) as unknown as {
      source: string;
      reviewStatus: string;
      parts: { core: unknown[]; persona: unknown[]; account: unknown[] };
      model: string;
      findings: unknown[];
    };
    expect(v).toMatchObject({ source: "assistant", reviewStatus: "needs_review", findings: [] });
    expect(v.model).toBeTruthy();
    expect([v.parts.core.length, v.parts.persona.length, v.parts.account.length]).toEqual([
      3, 1, 1,
    ]);
    expect(a.assistant).toEqual({ dropped: 0, codes: [] });
    expect(h.count("content_review")).toBe(0);
    expect(h.count("ai_invocation")).toBe(1);
  });
  it("drops an invented claim and flags it; the checker still flags a restricted claim and a tracking line", async () => {
    const { h, op } = setup();
    const a = await draft(h, op.id, "invented-claim");
    expect(a.assistant).toEqual({ dropped: 1, codes: ["claim_not_supplied"] });
    expect(
      (latest(a) as unknown as { parts: { core: { id: string }[] } }).parts.core.map((s) => s.id),
    ).toEqual(["c1", "c3"]);
    const r = await draft(h, op.id, "restricted-as-approved");
    expect(latest(r).findings.map((f) => f.code)).toEqual(["restricted_claim_uncovered"]);
    const t = await draft(h, op.id, "tracking-line");
    expect(latest(t).findings.map((f) => f.code)).toEqual(["tracked_behaviour"]);
  });
  it("refuses patient-like output and stores nothing; invalid output is ai_unavailable", async () => {
    const { h, op } = setup();
    expect((await problem(() => draft(h, op.id, "patient-like"))).codes).toEqual(["phi_guard"]);
    expect(await problem(() => draft(h, op.id, "invalid-shape"))).toMatchObject({
      status: 503,
      codes: ["ai_unavailable", "invalid_output"],
    });
    expect(h.count("content_asset")).toBe(0);
  });
  it("with the assistant off, refuses a draft and hand-writing still works", async () => {
    const { h, op, asset } = setup({ contentAi: false });
    expect(await problem(() => h.assistant.requestDraft(h.operator(), op.id, {}))).toMatchObject({
      status: 503,
      codes: ["ai_unavailable", "off"],
    });
    expect(asset().currentVersionNo).toBe(1);
    expect(op.id).toBeTruthy();
  });
  it("needs content.edit", async () => {
    const { h, op } = setup();
    expect((await problem(() => h.assistant.requestDraft(h.reader(), op.id, {}))).status).toBe(403);
  });
});
