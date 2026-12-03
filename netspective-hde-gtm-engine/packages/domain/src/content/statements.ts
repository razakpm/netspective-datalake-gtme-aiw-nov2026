import { createHash } from "node:crypto";
import { z } from "zod";

// Content statements (feature 009, research R-03, data-model "Typed values"). A version is three ordered
// parts of statements. A `fact` must carry an approved claim; a persona or account statement must name the
// allowed inputs it uses. The text hash covers every statement in order and is what an approval covers.

export const STATEMENT_KINDS = ["substantive", "fact", "framing", "question", "cta"] as const;
export type StatementKind = (typeof STATEMENT_KINDS)[number];
export const INPUT_KINDS = ["role", "public_fact", "recipient_provided"] as const;

export const StatementInputSchema = z
  .object({ kind: z.enum(INPUT_KINDS), ref: z.string().min(1).max(200) })
  .strict();
export const StatementSchema = z
  .object({
    id: z.string().min(1).max(40),
    kind: z.enum(STATEMENT_KINDS),
    text: z.string().min(1).max(600),
    claimId: z.string().min(1).max(100).optional(),
    claimVersionNo: z.number().int().min(1).optional(),
    inputs: z.array(StatementInputSchema).max(5).optional(),
  })
  .strict()
  .refine((s) => s.kind !== "fact" || s.claimId !== undefined, {
    message: "a fact needs a claimId",
    path: ["claimId"],
  });
export type Statement = z.infer<typeof StatementSchema>;

const personal = z
  .array(StatementSchema)
  .max(20)
  .refine((list) => list.every((s) => (s.inputs?.length ?? 0) > 0), {
    message: "a persona or account statement needs at least one input",
  });

export const PartsSchema = z
  .object({
    core: z.array(StatementSchema).max(20),
    persona: personal,
    account: personal,
  })
  .strict()
  .refine(
    (p) => {
      const ids = [...p.core, ...p.persona, ...p.account].map((s) => s.id);
      return new Set(ids).size === ids.length;
    },
    { message: "statement ids must be unique" },
  );
export type Parts = z.infer<typeof PartsSchema>;
export type PartName = keyof Parts;
export const PART_NAMES: readonly PartName[] = ["core", "persona", "account"];

/** Every statement with the part it belongs to, in order. */
export const statementsOf = (parts: Parts): { part: PartName; statement: Statement }[] =>
  PART_NAMES.flatMap((part) => parts[part].map((statement) => ({ part, statement })));

/** SHA-256 over every statement (part, id, kind, text, claim) in order. */
export function textHash(parts: Parts): string {
  const canonical = statementsOf(parts).map(({ part, statement: s }) => [
    part,
    s.id,
    s.kind,
    s.text,
    s.claimId ?? null,
    s.claimVersionNo ?? null,
  ]);
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
