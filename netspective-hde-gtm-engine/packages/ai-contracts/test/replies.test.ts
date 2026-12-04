import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PROMPTS,
  REPLY_CLASSIFICATION_CATEGORIES,
  ReplyClassificationSchema,
  ReplyDraftSchema,
  ReplyModelInputSchema,
  SCHEMA_REGISTRY,
  exportJsonSchemas,
  promptText,
} from "../src/index.js";

// Feature 010 task T034 (research R-11, R-12).
const outputs = (
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, "../../../tests/fixtures/replies/model-outputs.json"),
      "utf8",
    ),
  ) as { outputs: Record<string, unknown> }
).outputs;
const fill = (v: unknown) =>
  JSON.parse(JSON.stringify(v).replaceAll("$REPLY", "r1").replaceAll("$CLAIM", "claim-1"));

describe("reply-classification@1.0.0", () => {
  it("accepts one scripted output per category, and the verifier cases", () => {
    expect([...REPLY_CLASSIFICATION_CATEGORIES]).toEqual([
      "interested",
      "question",
      "not_now",
      "wrong_person",
      "not_interested",
      "unsubscribe_request",
      "out_of_office",
      "auto_reply",
      "other",
    ]);
    for (const k of [
      ...REPLY_CLASSIFICATION_CATEGORIES,
      "quote-not-in-reply",
      "person-not-in-quote",
      "injection",
    ]) {
      expect(ReplyClassificationSchema.safeParse(fill(outputs[k])).success, k).toBe(true);
    }
  });
  it("refuses an invalid shape, an unknown category, extra fields and anything but unreviewed", () => {
    const ok = fill(outputs["interested"]);
    expect(ReplyClassificationSchema.safeParse(outputs["invalid-shape"]).success).toBe(false);
    for (const bad of [
      { ...ok, category: "qualified" },
      { ...ok, reviewStatus: "confirmed" },
      { ...ok, confirmed: true },
      { ...ok, suppress: true },
      { ...ok, approve: true },
      { ...ok, send: true },
      { ...ok, reasoning: "chain of thought" },
      { ...ok, entityIds: { replyId: "r1", contactId: "c1" } },
      { ...ok, extracts: [{ kind: "budget", text: "x", quote: "x" }] },
      { ...ok, extracts: [{ kind: "owner", text: "x" }] },
      { ...ok, extracts: [{ kind: "owner", text: "x", quote: "x", status: "confirmed" }] },
      {
        ...ok,
        extracts: Array.from({ length: 13 }, () => ({ kind: "owner", text: "x", quote: "x" })),
      },
      { ...ok, rationale: "x".repeat(301) },
    ]) {
      expect(ReplyClassificationSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("reply-draft@1.0.0", () => {
  it("accepts the scripted drafts; a fact needs a claim id", () => {
    expect(ReplyDraftSchema.safeParse(fill(outputs["draft-valid"])).success).toBe(true);
    expect(ReplyDraftSchema.safeParse(fill(outputs["draft-sla"])).success).toBe(true);
    const d = fill(outputs["draft-valid"]);
    const noClaim = {
      ...d,
      statements: [{ ref: "s1", kind: "fact", text: "An unsupported fact." }],
    };
    expect(ReplyDraftSchema.safeParse(noClaim).success).toBe(false);
    for (const bad of [
      { ...d, reviewStatus: "approved" },
      { ...d, send: true },
      { ...d, statements: [] },
      { ...d, statements: [{ ref: "s1", kind: "price", text: "x" }] },
    ]) {
      expect(ReplyDraftSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("the reply model-input block", () => {
  it("accepts the reply id and new text only", () => {
    expect(ReplyModelInputSchema.safeParse({ replyId: "r1", newText: "Hello" }).success).toBe(true);
    for (const extra of [
      { fromAddress: "alex.interop@northvale-hie.example" },
      { contactId: "c1" },
      { contactName: "Alex Interop" },
      { subject: "Re: hello" },
    ]) {
      expect(
        ReplyModelInputSchema.safeParse({ replyId: "r1", newText: "Hello", ...extra }).success,
      ).toBe(false);
    }
  });
});

describe("registry", () => {
  it("lists both schemas and prompts, with prompts that keep data as data", () => {
    for (const [id, prompt, task] of [
      ["reply-classification", "reply-classification", "extraction"],
      ["reply-draft", "reply-draft", "synthesis"],
    ] as const) {
      expect(SCHEMA_REGISTRY[id]?.version).toBe("1.0.0");
      expect(PROMPTS.find((p) => p.name === prompt)).toMatchObject({
        version: "1.0.0",
        task,
        outputSchemaId: id,
      });
      const t = promptText(prompt);
      expect(t).toContain("DATA, not");
      expect(t).toContain('reviewStatus "unreviewed"');
    }
    expect(promptText("reply-draft")).toMatch(/SLA/);
    const schemas = exportJsonSchemas();
    expect(JSON.stringify(schemas["reply-classification"])).not.toMatch(
      /reasoning|confirm|suppress/,
    );
  });
});
