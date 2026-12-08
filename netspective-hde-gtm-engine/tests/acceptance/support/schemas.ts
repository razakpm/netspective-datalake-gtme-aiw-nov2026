import { z } from "zod";

// File formats of the acceptance suite (specs/014-acceptance-suite/contracts/acceptance-suite.md).

export const Owner = z.object({
  feature: z.string().regex(/^\d{3}$/),
  requirement: z.string().min(1),
});
export type Owner = z.infer<typeof Owner>;

export const ManifestEntry = z.object({
  id: z.string().min(1),
  owner: Owner,
  kind: z.enum(["scenario", "corpus", "matrix", "test", "planned", "none"]),
  checks: z.array(z.string()),
  /** Constitution principles (roman numerals) the entry covers (FR-024, SC-008). */
  principles: z.array(z.string().regex(/^[IVXL]+$/)).default([]),
  note: z.string().optional(),
});
export const Manifest = z.object({ entries: z.array(ManifestEntry).min(1) }).strict();
export type Manifest = z.infer<typeof Manifest>;

export const MatrixRow = z
  .object({
    values: z.record(z.string(), z.string()),
    expect: z.string().min(1),
    reason: z.string().min(1),
    openQuestion: z.string().optional(),
  })
  .strict();
export const MatrixFile = z
  .object({
    name: z.string().min(1),
    owner: Owner,
    dimensions: z.record(z.string(), z.array(z.string()).min(1)),
    /** Optional context a matrix needs to be evaluated (for example the offer a rule set applies to). */
    offerKey: z.string().optional(),
    period: z.object({ start: z.string(), end: z.string() }).optional(),
    rows: z.array(MatrixRow),
  })
  .strict();
export type MatrixFile = z.infer<typeof MatrixFile>;

export const KnownFailures = z
  .object({
    failures: z.array(
      z.object({
        id: z.string().min(1),
        ticket: z.string().min(1),
        owner: Owner,
        expires: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      }),
    ),
  })
  .strict();
export type KnownFailures = z.infer<typeof KnownFailures>;
