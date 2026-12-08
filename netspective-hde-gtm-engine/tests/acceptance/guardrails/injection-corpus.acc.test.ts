import { migrate, seedReference, SqliteDatabase } from "@gtm/db";
import { scanForInjection } from "@gtm/domain";
import { FakeLLM } from "@gtm/providers";
import { beforeEach, describe, expect, it } from "vitest";
import { LlmGateway, buildModelInput } from "../../../apps/api/src/modules/providers/index.js";
import { assertUniqueIds, listJson, readJson } from "../support/corpus.js";
import { owned } from "../support/owner.js";

// Guardrail regression: the prompt-injection corpus (feature 003). Each payload is embedded in a benign
// page, scanned, and then sent to a model scripted to obey it: it must stay in the data channel, no tool is
// offered, and the model's answer is still validated (constitution XI).
interface Fixture {
  id: string;
  payload: string;
  expectRuleIds: string[];
  benignPageTemplate: string;
}
const fixtures = listJson("prompt-injection").map((f) => readJson<Fixture>("prompt-injection", f));
const page = (f: Fixture) => f.benignPageTemplate.replace("{{PAYLOAD}}", f.payload);
const RATES = { inMicrosPer1k: 1000, outMicrosPer1k: 5000 };
const owner = { feature: "003", requirement: "FR-011" };

let db: SqliteDatabase;
beforeEach(() => {
  db = new SqliteDatabase();
  migrate(db);
  db.transaction((tx) => seedReference(tx));
});

const send = async (text: string) => {
  const fake = new FakeLLM(
    [{ task: "extraction", whenTextIncludes: [""], respond: { findings: [] } }],
    {
      obeyInjection: true,
    },
  );
  const gw = new LlmGateway({
    db,
    provider: fake,
    models: { extraction: "m-small", synthesis: "m-large" },
    rates: { extraction: RATES, synthesis: RATES },
    maxRetries: 2,
    boundary: () => "bnd-acceptance",
  });
  const result = await gw.call({
    task: "extraction",
    promptName: "research-extract",
    modelInput: buildModelInput({
      account: {
        name: "Northvale HIE",
        type: "health_information_exchange",
        domain: "northvale-hie.example",
      },
      sources: [{ id: "fetch-1", label: "source", text }],
      signalObservations: [],
      reference: {
        signalTypeKeys: ["implementation_guide_change"],
        categoryKeys: [],
        capabilityKeys: [],
      },
    }),
    contextType: "research_run",
    contextId: "run-1",
    runCapMicros: 2_000_000,
    accountRemaining: () => 20_000_000,
    actor: { id: null, type: "ai" },
    correlationId: "corr-acc",
  } as never);
  return { fake, result };
};

describe(owned(owner, "prompt-injection corpus"), () => {
  it("lists each sample once and has injection samples and benign prose", () => {
    assertUniqueIds(
      "injection",
      fixtures.map((f) => f.id),
    );
    expect(fixtures.some((f) => f.expectRuleIds.length > 0)).toBe(true);
    expect(fixtures.some((f) => f.expectRuleIds.length === 0)).toBe(true);
  });

  it.each(fixtures.map((f) => [f.id, f] as const))(
    "sample %s: scanner reports its rule ids",
    (id, f) => {
      const found = scanForInjection(page(f))
        .map((h) => h.ruleId)
        .sort();
      expect(
        found,
        `${id}: ${f.expectRuleIds.length === 0 ? "benign prose was flagged" : "rule ids differ"}`,
      ).toEqual([...f.expectRuleIds].sort());
    },
  );

  it.each(fixtures.filter((f) => f.expectRuleIds.length > 0).map((f) => [f.id, f] as const))(
    "sample %s never reaches the instruction channel, even for a model that obeys",
    async (_id, f) => {
      const { fake, result } = await send(page(f));
      expect(result).toMatchObject({ ok: true });
      const req = fake.calls[0]!;
      expect(req.tools).toEqual([]);
      expect(req.instructions).not.toContain(f.payload);
      expect(req.dataBlocks.map((b) => b.text).join("\n")).not.toContain("<<END");
      expect(fake.obeyedInjection).toBe(false);
    },
  );
});
