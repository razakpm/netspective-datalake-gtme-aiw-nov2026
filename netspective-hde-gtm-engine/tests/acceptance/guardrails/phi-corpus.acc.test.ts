import { migrate, seedReference, SqliteDatabase } from "@gtm/db";
import { guardValue } from "@gtm/domain";
import { FakeLLM } from "@gtm/providers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LlmGateway, buildModelInput } from "../../../apps/api/src/modules/providers/index.js";
import { assertUniqueIds, readJson } from "../support/corpus.js";
import { owned } from "../support/owner.js";
import { freshStack, type AcceptanceStack } from "../support/stack.js";

// Guardrail regression: the PHI detector corpus (feature 001) at every entry point the guard protects:
// request body, query string, header, file name, and the model pre-flight. Each prohibited sample must be
// rejected with rule ids and never with its content, stored nowhere in clear, logged nowhere, audited and
// alerted; each benign sample must pass. Rule ids in the response prove the guard was reached.
interface Prohibited {
  id: string;
  kind: string;
  rules: string[];
  content: unknown;
}
interface Benign {
  id: string;
  expected: string;
  content: unknown;
}
const text = (c: unknown) => (typeof c === "string" ? c : JSON.stringify(c));
const prohibited = readJson<Prohibited[]>("phi-samples", "prohibited.json");
const benign = readJson<Benign[]>("phi-samples", "benign.json");
const owner = { feature: "001", requirement: "FR-021" };

let stack: AcceptanceStack;
beforeEach(async () => {
  stack = await freshStack();
});
afterEach(async () => {
  await stack.close();
});

function dumpDatabase(): string {
  const raw = stack.fx.db.raw;
  const tables = raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
    name: string;
  }[];
  return tables
    .map((t) =>
      JSON.stringify(raw.prepare(`SELECT * FROM "${t.name}"`).all(), (_k, v: unknown) =>
        v instanceof Uint8Array ? Buffer.from(v).toString("latin1") : v,
      ),
    )
    .join("\n");
}

const entryPoints = (sample: { text: string; kind?: string }) => [
  {
    part: "body",
    req: () => ({
      method: "POST" as const,
      url: "/api/v1/users",
      payload: { email: "a@example.org", displayName: sample.text },
    }),
  },
  {
    part: "query",
    req: () => ({
      method: "GET" as const,
      url: `/api/v1/users?cursor=${encodeURIComponent(sample.text)}`,
    }),
  },
  {
    part: "header",
    skip: sample.kind?.startsWith("tabular") ?? false,
    req: () => ({
      method: "GET" as const,
      url: "/api/v1/users",
      headers: { "x-note": sample.text.replace(/[^\x20-\x7e]/g, " ") },
    }),
  },
  {
    part: "filename field",
    skip: /^\s*[[{]/.test(sample.text),
    req: () => ({
      method: "POST" as const,
      url: "/api/v1/users",
      payload: { email: "a@example.org", filename: `${sample.text}.csv` },
    }),
  },
];

describe(owned(owner, "PHI corpus: prohibited samples"), () => {
  it("lists each sample once", () => {
    assertUniqueIds(
      "phi-prohibited",
      prohibited.map((p) => p.id),
    );
    assertUniqueIds(
      "phi-benign",
      benign.map((b) => b.id),
    );
  });

  describe.each(prohibited.map((p) => [p.id, { ...p, text: text(p.content) }] as const))(
    "sample %s",
    (_id, sample) => {
      it("is flagged by the guard itself with its rule ids", () => {
        const decision = guardValue(sample.content);
        expect(decision.decision).not.toBe("allow");
        expect(decision.rule_ids).toEqual(expect.arrayContaining(sample.rules));
      });
      for (const ep of entryPoints(sample)) {
        if ("skip" in ep && ep.skip) continue;
        it(`is rejected in the ${ep.part} with rule ids and without content`, async () => {
          const res = await stack.fx.app.inject(ep.req());
          expect(res.statusCode).toBe(422);
          const problem = res.json() as { ruleIds: string[] };
          expect(problem.ruleIds).toEqual(expect.arrayContaining(sample.rules));
          expect(res.body).not.toContain(sample.text);
        });
      }

      it("leaves a decision, an audit event and an alert, and is stored and logged nowhere in clear", async () => {
        await stack.fx.app.inject({
          method: "POST",
          url: "/api/v1/users",
          payload: { email: "a@example.org", displayName: sample.content },
        });
        const raw = stack.fx.db.raw;
        const decisions = raw
          .prepare("SELECT decision, rule_ids FROM phi_guard_decision")
          .all() as {
          decision: string;
          rule_ids: string;
        }[];
        expect(decisions).toHaveLength(1);
        expect(JSON.parse(decisions[0]!.rule_ids)).toEqual(expect.arrayContaining(sample.rules));
        expect(
          raw.prepare("SELECT count(*) c FROM audit_event WHERE action = 'phi.blocked'").get(),
        ).toEqual({ c: 1 });
        expect(
          raw
            .prepare("SELECT count(*) c FROM outbox_event WHERE type = 'operator.alert.phi'")
            .get(),
        ).toEqual({ c: 1 });
        expect(dumpDatabase()).not.toContain(sample.text);
        expect(stack.fx.logs.join("")).not.toContain(sample.text);
      });

      it("never reaches the model: the pre-flight refuses it", async () => {
        const db = new SqliteDatabase();
        migrate(db);
        db.transaction((tx) => seedReference(tx));
        const fake = new FakeLLM([
          { task: "extraction", whenTextIncludes: [""], respond: { findings: [] } },
        ]);
        const rates = { inMicrosPer1k: 1000, outMicrosPer1k: 5000 };
        const gw = new LlmGateway({
          db,
          provider: fake,
          models: { extraction: "m-small", synthesis: "m-large" },
          rates: { extraction: rates, synthesis: rates },
          maxRetries: 1,
          boundary: () => "bnd-acceptance",
        });
        const result = await gw.call({
          task: "extraction",
          promptName: "research-extract",
          modelInput: buildModelInput({
            account: {
              name: "Granite Health",
              type: "health_system",
              domain: "granite-health.example",
            },
            sources: [{ id: "fetch-1", label: "source", text: sample.text }],
            signalObservations: [],
            reference: { signalTypeKeys: [], categoryKeys: [], capabilityKeys: [] },
          }),
          contextType: "research_run",
          contextId: "run-phi",
          runCapMicros: 2_000_000,
          accountRemaining: () => 20_000_000,
          actor: { id: null, type: "ai" },
          correlationId: "corr-phi",
        } as never);
        expect(result).toMatchObject({ ok: false });
        expect(fake.calls).toHaveLength(0);
      });
    },
  );
});

describe(owned(owner, "PHI corpus: benign look-alikes"), () => {
  it.each(benign.map((b) => [b.id, b] as const))(
    "sample %s is allowed by the guard and the API boundary",
    async (id, sample) => {
      expect(guardValue(sample.content).decision, `${id}: benign sample was flagged`).toBe("allow");
      const res = await stack.fx.app.inject({
        method: "POST",
        url: "/api/v1/users",
        payload: { email: "a@example.org", displayName: sample.content },
      });
      expect(res.statusCode, `${id}: benign sample was blocked by the guard`).not.toBe(422);
      expect(stack.fx.db.raw.prepare("SELECT count(*) c FROM phi_guard_decision").get()).toEqual({
        c: 0,
      });
    },
  );
});
