import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { OfferRecommendationExplainSchema } from "./offer-recommendation.js";
import {
  AccountHypothesisProposalsSchema,
  AccountResearchSummarySchema,
  ProblemInterpretationSchema,
  SignalExtractionSchema,
} from "./research.js";
import { QualificationAssessmentSchema } from "./qualification.js";
import { ClaimReviewSchema, ContentDraftSchema } from "./content.js";
import { WorkshopBriefSchema, WorkshopFindingsDraftSchema } from "./workshop.js";
import { ReplyClassificationSchema, ReplyDraftSchema } from "./replies.js";
import { IntentAssessmentSchema, NextBestActionSchema } from "./intent.js";

// Schema registry (feature 004, research R-04): schemas by id and version, JSON Schema export, and the
// versioned prompt files. A prompt change is a new version; only identity and hash go in the database.

export interface SchemaEntry {
  id: string;
  version: string;
  schema: z.ZodType;
}

export const SCHEMA_REGISTRY: Readonly<Record<string, SchemaEntry>> = {
  "signal-extraction": {
    id: "signal-extraction",
    version: "1.0.0",
    schema: SignalExtractionSchema,
  },
  "account-research-summary": {
    id: "account-research-summary",
    version: "1.0.0",
    schema: AccountResearchSummarySchema,
  },
  "account-hypothesis-proposals": {
    id: "account-hypothesis-proposals",
    version: "1.0.0",
    schema: AccountHypothesisProposalsSchema,
  },
  "problem-interpretation": {
    id: "problem-interpretation",
    version: "1.0.0",
    schema: ProblemInterpretationSchema,
  },
  "offer-recommendation-explain": {
    id: "offer-recommendation-explain",
    version: "1.0.0",
    schema: OfferRecommendationExplainSchema,
  },
  "workshop-preparation-brief": {
    id: "workshop-preparation-brief",
    version: "1.0.0",
    schema: WorkshopBriefSchema,
  },
  "workshop-findings-draft": {
    id: "workshop-findings-draft",
    version: "1.0.0",
    schema: WorkshopFindingsDraftSchema,
  },
  "qualification-assessment": {
    id: "qualification-assessment",
    version: "1.0.0",
    schema: QualificationAssessmentSchema,
  },
  "content-draft": {
    id: "content-draft",
    version: "1.0.0",
    schema: ContentDraftSchema,
  },
  "claim-review": {
    id: "claim-review",
    version: "1.0.0",
    schema: ClaimReviewSchema,
  },
  "reply-classification": {
    id: "reply-classification",
    version: "1.0.0",
    schema: ReplyClassificationSchema,
  },
  "reply-draft": {
    id: "reply-draft",
    version: "1.0.0",
    schema: ReplyDraftSchema,
  },
  "intent-assessment": {
    id: "intent-assessment",
    version: "1.0.0",
    schema: IntentAssessmentSchema,
  },
  "next-best-action": {
    id: "next-best-action",
    version: "1.0.0",
    schema: NextBestActionSchema,
  },
};

export function exportJsonSchemas(): Record<string, unknown> {
  return Object.fromEntries(
    Object.values(SCHEMA_REGISTRY).map((e) => [
      e.id,
      { ...(z.toJSONSchema(e.schema) as object), $id: `${e.id}@${e.version}` },
    ]),
  );
}

export interface PromptDefinition {
  name:
    | "research-extract"
    | "hypothesis-propose"
    | "problem-interpret"
    | "offer-explain"
    | "workshop-brief"
    | "workshop-findings"
    | "qualification-assessment"
    | "content-draft"
    | "claim-review"
    | "reply-classification"
    | "reply-draft"
    | "gtm-reasoning";
  version: string;
  task: "extraction" | "synthesis" | "interpretation";
  outputSchemaId: string;
}

export const PROMPTS: readonly PromptDefinition[] = [
  {
    name: "research-extract",
    version: "1.0.0",
    task: "extraction",
    outputSchemaId: "signal-extraction",
  },
  {
    name: "hypothesis-propose",
    version: "1.0.0",
    task: "synthesis",
    outputSchemaId: "account-hypothesis-proposals",
  },
  {
    name: "problem-interpret",
    version: "1.0.0",
    task: "interpretation",
    outputSchemaId: "problem-interpretation",
  },
  {
    name: "offer-explain",
    version: "1.0.0",
    task: "synthesis",
    outputSchemaId: "offer-recommendation-explain",
  },
  {
    name: "workshop-brief",
    version: "1.0.0",
    task: "synthesis",
    outputSchemaId: "workshop-preparation-brief",
  },
  {
    name: "workshop-findings",
    version: "1.0.0",
    task: "synthesis",
    outputSchemaId: "workshop-findings-draft",
  },
  {
    name: "qualification-assessment",
    version: "1.0.0",
    task: "synthesis",
    outputSchemaId: "qualification-assessment",
  },
  {
    name: "content-draft",
    version: "1.0.0",
    task: "synthesis",
    outputSchemaId: "content-draft",
  },
  {
    name: "claim-review",
    version: "1.0.0",
    task: "synthesis",
    outputSchemaId: "claim-review",
  },
  {
    name: "reply-classification",
    version: "1.0.0",
    task: "extraction",
    outputSchemaId: "reply-classification",
  },
  {
    name: "reply-draft",
    version: "1.0.0",
    task: "synthesis",
    outputSchemaId: "reply-draft",
  },
  {
    name: "gtm-reasoning",
    version: "1.0.0",
    task: "synthesis",
    outputSchemaId: "next-best-action",
  },
];

export function promptText(name: PromptDefinition["name"]): string {
  return readFileSync(join(import.meta.dirname, "prompts", `${name}.md`), "utf8");
}

export function promptHash(name: PromptDefinition["name"]): string {
  return createHash("sha256").update(promptText(name)).digest("hex");
}
