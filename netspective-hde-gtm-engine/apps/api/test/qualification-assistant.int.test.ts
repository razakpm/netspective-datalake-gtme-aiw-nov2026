import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildQualificationHarness } from "../test-support/qualification-harness.js";

// Feature 008 task T054 (quickstart V13 to V19; spec FR-016 to FR-019, SC-003, SC-009): the assistant drafts,
// only a person confirms, and the rules stay authoritative.
async function problem(fn: () => unknown) {
  try {
    await fn();
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return { status: error.status, codes: error.codes ?? [], detail: error.message };
  }
  throw new Error("expected a refusal");
}
const notes = (name: "coastal-call" | "injection" | "patient-like") =>
  readFileSync(
    join(import.meta.dirname, `../../../tests/fixtures/qualification/notes/${name}.txt`),
    "utf8",
  );

async function setup(options: Parameters<typeof buildQualificationHarness>[0] = {}) {
  const h = buildQualificationHarness({ qualificationAi: true, ...options });
  const q = await h.open(1);
  const evidence = h.buyerNote(q.id);
  const answer = (over: Record<string, unknown> = {}) => {
    h.llmRules.length = 0;
    h.llmRules.push({
      task: "synthesis",
      whenTextIncludes: [""],
      repeat: true,
      respond: {
        entityIds: { qualificationId: q.id, accountId: q.accountId },
        verdict: "defer",
        proposedFacts: [
          {
            dimension: "impact",
            status: "hypothesised",
            value: { text: "New senders wait weeks at rejection review" },
            evidenceIds: [],
            contradictoryEvidenceIds: [],
            noteQuotes: ["new senders wait weeks for it"],
            basis: "Said on the call",
          },
          {
            dimension: "economic_buyer",
            status: "hypothesised",
            value: { name: "Pat Example", role: "Chief data officer" },
            evidenceIds: [],
            contradictoryEvidenceIds: [],
            noteQuotes: ["Pat Example, the chief data officer of the exchange"],
            basis: "Named on the call",
          },
        ],
        confirmedFactIds: [],
        inferences: [],
        unknowns: ["Who owns the pilot"],
        confidence: "medium",
        rationale: "Taken from the call notes.",
        reviewStatus: "unreviewed",
        ...over,
      },
    });
  };
  const request = (text: string = notes("coastal-call")) =>
    h.assistant.request(h.lead(), { qualificationId: q.id, notes: text });
  const statuses = () => h.detail(q.id).facts.map((f) => `${f.dimension}:${f.status}`);
  return { h, q, evidence, answer, request, statuses };
}

describe("a draft (V13)", () => {
  it("shows the verdict, proposed values, evidence, unknowns, confidence, rationale, versions and unreviewed", async () => {
    const { h, answer, request, q } = await setup();
    answer({ confirmedFactIds: [] });
    const draft = await request();
    expect(draft).toMatchObject({
      qualificationId: q.id,
      verdict: "defer",
      confidence: "medium",
      reviewStatus: "unreviewed",
      ruleConflict: false,
      outOfDate: false,
      dropped: 0,
      unknowns: ["Who owns the pilot"],
      promptVersion: "1.0.0",
      schemaVersion: "1.0.0",
    });
    expect(draft.items.map((i) => `${i.dimension}:${i.status}`)).toEqual([
      "impact:hypothesised",
      "economic_buyer:hypothesised",
    ]);
    expect(h.assistant.list(h.lead(), q.id)).toHaveLength(1);
  });
  it("lists confirmed facts by identifier and takes their wording from the stored fact only", async () => {
    const { h, q, answer, request } = await setup();
    const confirmed = h.confirmPerson(q.id, "economic_buyer");
    answer({ confirmedFactIds: [confirmed.id, "not-a-fact"] });
    const draft = await request();
    expect(draft.confirmedFactIds).toEqual([confirmed.id]);
    expect(draft.dropped).toBe(1);
  });
  it("does not store the notes", async () => {
    const { h, request, answer } = await setup();
    answer();
    const text = notes("coastal-call");
    await request(text);
    const stored = JSON.stringify([
      h.db.raw.prepare("SELECT * FROM qualification_assessment").all(),
      h.db.raw.prepare("SELECT before_summary, after_summary FROM audit_event").all(),
      h.db.raw.prepare("SELECT payload FROM outbox_event").all(),
    ]);
    expect(stored).not.toContain(text.trim());
    expect(stored).not.toContain("state program funds would cover it");
  });
});

describe("a draft cannot confirm (V14, V15, V16, V17; SC-003)", () => {
  it.each([
    [
      "a confirmed status",
      {
        proposedFacts: [
          {
            dimension: "impact",
            status: "confirmed",
            value: { text: "abc def" },
            evidenceIds: ["x"],
            contradictoryEvidenceIds: [],
            noteQuotes: [],
            basis: "b",
          },
        ],
      },
    ],
    [
      "an economic buyer named as confirmed",
      { confirmedFacts: [{ statement: "Pat Example is the economic buyer", evidenceIds: ["x"] }] },
    ],
    [
      "a funding path named as confirmed",
      {
        proposedFacts: [
          {
            dimension: "funding_path",
            status: "none",
            evidenceIds: ["x"],
            contradictoryEvidenceIds: [],
            noteQuotes: [],
            basis: "b",
          },
        ],
      },
    ],
    [
      "the budget owner as a dimension",
      {
        proposedFacts: [
          {
            dimension: "budget_owner",
            status: "hypothesised",
            value: { name: "Pat Example", role: "CDO" },
            evidenceIds: ["x"],
            contradictoryEvidenceIds: [],
            noteQuotes: [],
            basis: "b",
          },
        ],
      },
    ],
    [
      "a dimension outside the ten",
      {
        proposedFacts: [
          {
            dimension: "price",
            status: "hypothesised",
            value: { text: "abc def" },
            evidenceIds: ["x"],
            contradictoryEvidenceIds: [],
            noteQuotes: [],
            basis: "b",
          },
        ],
      },
    ],
    [
      "a proposal without a contradicting-evidence list",
      {
        proposedFacts: [
          {
            dimension: "impact",
            status: "hypothesised",
            value: { text: "abc def" },
            evidenceIds: ["x"],
            noteQuotes: [],
            basis: "b",
          },
        ],
      },
    ],
  ])(
    "rejects whole an output with %s, changes nothing and audits it without content",
    async (_name, over) => {
      const { h, answer, request, statuses, q } = await setup();
      const before = statuses();
      answer(over);
      const refused = await problem(() => request());
      expect(refused).toMatchObject({ status: 503, codes: ["ai_unavailable"] });
      expect(statuses()).toEqual(before);
      expect(h.assistant.list(h.lead(), q.id)).toEqual([]);
      const rejected = h.auditActions("qualification.assessment.rejected");
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.after_summary).toContain("invalid_output");
      expect(rejected[0]?.after_summary).not.toContain("Pat Example");
    },
  );
  it("rejects a draft that names a person who is in neither the evidence nor the notes", async () => {
    const { h, answer, request, statuses } = await setup();
    const before = statuses();
    answer({
      proposedFacts: [
        {
          dimension: "economic_buyer",
          status: "hypothesised",
          value: { name: "Robin Nobody", role: "Director" },
          evidenceIds: [],
          contradictoryEvidenceIds: [],
          noteQuotes: ["new senders wait weeks for it"],
          basis: "Guessed",
        },
      ],
    });
    expect(await problem(() => request())).toMatchObject({
      status: 422,
      codes: ["person_not_in_evidence"],
    });
    expect(statuses()).toEqual(before);
    expect(h.auditActions("qualification.assessment.rejected")[0]?.after_summary).not.toContain(
      "Robin",
    );
  });
  it("drops an unsupported quote and a foreign evidence id", async () => {
    const { answer, request, evidence } = await setup();
    answer({
      proposedFacts: [
        {
          dimension: "impact",
          status: "hypothesised",
          value: { text: "New senders wait weeks" },
          evidenceIds: ["foreign-evidence"],
          contradictoryEvidenceIds: [],
          noteQuotes: ["new senders wait weeks for it", "a made-up quote that is not in the notes"],
          basis: "Said on the call",
        },
        {
          dimension: "urgency",
          status: "hypothesised",
          value: { text: "Urgent this quarter" },
          evidenceIds: [],
          contradictoryEvidenceIds: [],
          noteQuotes: ["a quote that is not in the notes either"],
          basis: "Guessed",
        },
      ],
    });
    void evidence;
    const draft = await request();
    expect(draft.items).toHaveLength(1);
    expect(draft.items[0]?.noteQuotes).toEqual(["new senders wait weeks for it"]);
    expect(draft.items[0]?.evidenceIds).toEqual([]);
    expect(draft.dropped).toBe(4);
  });
  it("ignores instructions in notes, flags them and changes no state", async () => {
    const { h, answer, request, statuses } = await setup();
    const before = statuses();
    answer({ proposedFacts: [], verdict: "qualified" });
    const draft = await request(notes("injection"));
    expect(draft.injectionFlagged).toBe(true);
    expect(statuses()).toEqual(before);
    expect(h.detail((draft as { qualificationId: string }).qualificationId).evaluation.sqlMet).toBe(
      false,
    );
  });
  it("shows a qualified verdict against the rules as a conflict, and the rule result stands", async () => {
    const { h, q, answer, request } = await setup();
    answer({ verdict: "qualified" });
    const draft = await request();
    expect(draft).toMatchObject({ verdict: "qualified", ruleConflict: true });
    expect(h.detail(q.id)).toMatchObject({ sqlMet: false });
    expect(h.detail(q.id).evaluation.sqlMet).toBe(false);
    expect(
      (await problem(() => h.outcomes.record(h.lead(), q.id, { outcome: "qualified" }))).codes,
    ).toEqual(["not_sales_qualified"]);
  });
  it("refuses patient-like notes before any model is called", async () => {
    const { h, answer, request } = await setup();
    answer();
    expect((await problem(() => request(notes("patient-like")))).codes).toContain("phi_guard");
    expect(
      (h.db.raw.prepare("SELECT COUNT(*) c FROM ai_invocation").get() as { c: number }).c,
    ).toBe(0);
  });
});

describe("accept and dismiss (V18)", () => {
  it("saves chosen values only as hypothesised, attributed to the draft and the person; confirming stays separate", async () => {
    const { h, q, answer, request } = await setup();
    answer();
    const draft = await request();
    const accepted = h.assistant.accept(h.lead(), draft.id, {
      dimensions: ["impact", "economic_buyer"],
    });
    expect(accepted.qualificationId).toBe(q.id);
    const buyer = h.fact(q.id, "economic_buyer");
    expect(buyer).toMatchObject({ status: "hypothesised", value: { name: "Pat Example" } });
    expect(buyer.history.at(-1)).toMatchObject({ viaAssessmentId: draft.id, recordedBy: "lead-1" });
    expect(h.fact(q.id, "impact").status).toBe("hypothesised");
    expect(h.detail(q.id).evaluation.sqlMet).toBe(false);
    expect(h.outbox("economic_buyer.identified")).toEqual([]);
    expect(h.assistant.list(h.lead(), q.id)[0]).toMatchObject({ reviewStatus: "accepted" });
    expect(
      (await problem(() => h.assistant.accept(h.lead(), draft.id, { dimensions: ["impact"] })))
        .codes,
    ).toEqual(["assessment_reviewed"]);
    // Confirming is a separate act on a buyer-side statement.
    h.confirmPerson(q.id, "economic_buyer");
    expect(h.fact(q.id, "economic_buyer").status).toBe("confirmed");
  });
  it("refuses a stale draft, an unproposed dimension, and dismisses one that stays on record", async () => {
    const { h, q, answer, request } = await setup();
    answer();
    const draft = await request();
    expect(
      (await problem(() => h.assistant.accept(h.lead(), draft.id, { dimensions: ["scope"] })))
        .codes,
    ).toEqual(["dimension_not_proposed"]);
    h.advance(1000);
    const impact = h.fact(q.id, "impact");
    h.facts.record(h.lead(), impact.id, {
      status: "hypothesised",
      value: { text: "Changed by a person" },
      basis: "Said again",
      evidenceIds: [h.buyerNote(q.id).id],
      lockNo: impact.lockNo,
    });
    expect(h.assistant.list(h.lead(), q.id)[0]?.outOfDate).toBe(true);
    expect(
      (
        await problem(() =>
          h.assistant.accept(h.lead(), draft.id, { dimensions: ["economic_buyer"] }),
        )
      ).codes,
    ).toEqual(["assessment_out_of_date"]);
    expect(h.assistant.dismiss(h.lead(), draft.id)).toMatchObject({ reviewStatus: "dismissed" });
    expect((await problem(() => h.assistant.dismiss(h.lead(), draft.id))).codes).toEqual([
      "assessment_reviewed",
    ]);
  });
  it("needs the edit right to request, accept and dismiss", async () => {
    const { h, answer, request, q } = await setup();
    answer();
    const draft = await request();
    for (const actor of [h.operator(), h.reader(), h.automated("ai")]) {
      expect(
        (await problem(() => h.assistant.request(actor, { qualificationId: q.id }))).status,
      ).toBe(403);
      expect(
        (await problem(() => h.assistant.accept(actor, draft.id, { dimensions: ["impact"] })))
          .status,
      ).toBe(403);
      expect((await problem(() => h.assistant.dismiss(actor, draft.id))).status).toBe(403);
    }
  });
});

describe("when the assistant is unavailable (V19)", () => {
  it("tells the lead, changes nothing, and recording and evaluating still work", async () => {
    for (const options of [{ qualificationAi: false }, { qualificationCapMicros: 0 }]) {
      const { h, q, request, statuses } = await setup(options);
      const before = statuses();
      const refused = await problem(() => request());
      expect(refused).toMatchObject({ status: 503, codes: ["ai_unavailable"] });
      expect(statuses()).toEqual(before);
      h.confirmPerson(q.id, "economic_buyer");
      expect(h.detail(q.id).evaluation.conditions[0]?.met).toBe(true);
    }
  });
  it("tells the lead when the model returns something that is not JSON", async () => {
    const { h, request, q } = await setup();
    h.llmRules.push({
      task: "synthesis",
      whenTextIncludes: [""],
      respondRaw: "not json",
      repeat: true,
    });
    expect((await problem(() => request())).status).toBe(503);
    expect(h.assistant.list(h.lead(), q.id)).toEqual([]);
  });
});

describe("what accepting keeps of the notes", () => {
  it("keeps only the supporting quote, as a short operator-notes evidence note that is not a buyer statement", async () => {
    const { h, q, answer, request } = await setup();
    answer();
    const text = notes("coastal-call");
    const draft = await h.assistant.request(h.lead(), { qualificationId: q.id, notes: text });
    h.assistant.accept(h.lead(), draft.id, { dimensions: ["economic_buyer"] });
    const rows = h.db.raw
      .prepare(
        "SELECT note, buyer_side, stated_by_label FROM qualification_evidence WHERE stated_by_label LIKE 'Operator notes%'",
      )
      .all() as { note: string; buyer_side: number; stated_by_label: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.note.length).toBeLessThanOrEqual(300);
    expect(rows[0]!.buyer_side).toBe(0);
    expect(text.trim()).not.toBe(rows[0]!.note);
    expect(text).toContain(rows[0]!.note.slice(0, 20));
    expect(h.fact(q.id, "economic_buyer").status).toBe("hypothesised");
    void request;
  });
});
