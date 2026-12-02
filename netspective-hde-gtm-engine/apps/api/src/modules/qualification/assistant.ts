import type { QualificationAssessment } from "@gtm/ai-contracts";
import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  guardValue,
  scanForInjection,
  verifyAssessment,
  type AssessmentDraft,
  type FactValue,
} from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import {
  audited,
  auditedAsync,
  CatalogueRefusal,
  guardFreeText,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { recordAudit } from "../audit/index.js";
import { evidenceFor } from "../icp/index.js";
import { buildModelInput } from "../providers/index.js";
import { finalisedFindings } from "../workshops/index.js";
import { auditChange, notFound, qualificationOr404, refuse } from "./actor.js";
import type { EvaluationService } from "./evaluation.js";
import { factsForRules } from "./evaluation.js";
import type { FactService } from "./facts.js";
import { callModel, type ModelDeps } from "./model.js";
import {
  factsChangedSince,
  getAssessment,
  getFactHead,
  insertAssessment,
  insertEvidence,
  insertProblemStatement,
  listAssessments,
  listFactHeads,
  listFactVersions,
  listProblemStatements,
  reviewAssessment,
  type AssessmentRow,
} from "./repository.js";

// The qualification assistant (feature 008, spec FR-016 to FR-019, research R-07). It drafts from the
// workshop's finalised findings, the evidence and the lead's pasted notes only. The schema allows only
// hypothesised or unknown, so a draft that tries to confirm is rejected whole and audited; the verifier then
// drops what the evidence does not bear out; the rules stay authoritative. Accepting saves hypothesised or
// unknown values through the normal fact path, attributed to the draft and to the person. The notes are
// never stored.

export const RequestAssessmentSchema = z
  .object({
    qualificationId: z.string().min(1).max(100),
    notes: z.string().trim().min(20).max(8000).optional(),
  })
  .strict();
export const AcceptSchema = z
  .object({ dimensions: z.array(z.string().min(1).max(40)).min(1).max(10) })
  .strict();

interface Content {
  proposedFacts: AssessmentDraft["proposedFacts"];
  confirmedFactIds: string[];
  inferences: AssessmentDraft["inferences"];
  unknowns: string[];
  dropped: number;
}

export interface AssessmentDto {
  id: string;
  qualificationId: string;
  verdict: AssessmentRow["verdict"];
  confidence: AssessmentRow["confidence"];
  rationale: string;
  reviewStatus: AssessmentRow["reviewStatus"];
  ruleConflict: boolean;
  injectionFlagged: boolean;
  outOfDate: boolean;
  model: string;
  promptVersion: string;
  schemaVersion: string;
  items: AssessmentDraft["proposedFacts"];
  confirmedFactIds: string[];
  inferences: AssessmentDraft["inferences"];
  unknowns: string[];
  dropped: number;
  createdAt: string;
}

const factText = (value: FactValue | null): string | undefined => {
  if (!value) return undefined;
  if ("name" in value) return `${value.name}, ${value.role}`;
  if ("text" in value) return value.text;
  if ("category" in value) return value.category;
  return undefined;
};

export class AssistantService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly model: ModelDeps,
    private readonly evaluations: EvaluationService,
    private readonly facts: FactService,
    private readonly today: (at: Date) => string,
    private readonly notesMax: number,
  ) {}

  async request(actor: CatalogueActor, raw: unknown): Promise<AssessmentDto> {
    return auditedAsync(
      this.db,
      actor,
      "qualification.assessment.request.refused",
      "qualification",
      null,
      async () => {
        requirePermission(actor, "qualification.edit");
        const input = parseOrThrow(RequestAssessmentSchema, raw);
        const notes = input.notes ?? "";
        if (notes.length > this.notesMax) {
          throw refuse(422, ["notes_too_long"], "The notes are too long.");
        }
        // Patient-like notes are refused before any model is called.
        if (notes) guardFreeText({ notes });

        const context = this.db.transaction((tx) => this.gather(tx, input.qualificationId));
        const unavailable = (detail: string, code = "ai_unavailable") =>
          new CatalogueRefusal(503, "No draft", [code], [], detail);
        const result = await callModel<QualificationAssessment>(this.db, this.model, actor, {
          accountId: context.q.accountId,
          contextId: context.q.id,
          input: (account) =>
            buildModelInput({
              account,
              sources: [],
              signalObservations: [],
              qualification: context.modelInput,
              ...(notes ? { notes } : {}),
              reference: { signalTypeKeys: [], categoryKeys: [], capabilityKeys: [] },
            }),
        });
        if (!result.ok) {
          // A draft that tries to confirm, or does not fit the schema, is rejected whole and audited by code.
          if (result.code === "invalid_output")
            this.auditRejected(actor, context.q.id, ["invalid_output"]);
          throw unavailable(result.notice);
        }
        const data = result.data;
        if (
          data.entityIds.qualificationId !== context.q.id ||
          data.entityIds.accountId !== context.q.accountId ||
          guardValue(data).decision !== "allow"
        ) {
          this.auditRejected(actor, context.q.id, ["entity_mismatch_or_phi"]);
          throw unavailable("The assistant's answer was not usable. Record the facts by hand.");
        }
        const verified = verifyAssessment(data as unknown as AssessmentDraft, {
          evidence: context.evidence,
          notes,
          facts: context.factRefs,
          sqlMet: context.sqlMet,
        });
        if (!verified.ok) {
          this.auditRejected(actor, context.q.id, verified.codes);
          throw new CatalogueRefusal(
            422,
            "Draft rejected",
            verified.codes,
            [],
            "The draft named a person who is not in the evidence or the notes, so it was rejected.",
          );
        }
        const injectionFlagged =
          scanForInjection(notes).length > 0 ||
          scanForInjection(context.modelInput.findings).length > 0;
        const content: Content = {
          proposedFacts: verified.value.proposedFacts,
          confirmedFactIds: verified.value.confirmedFactIds,
          inferences: verified.value.inferences,
          unknowns: verified.value.unknowns,
          dropped: verified.dropped,
        };
        return this.db.transaction((tx) => {
          const row: AssessmentRow = {
            id: uuidv7(),
            qualificationId: context.q.id,
            evaluationId: context.evaluationId,
            verdict: verified.value.verdict,
            contentJson: JSON.stringify(content),
            ruleConflict: verified.ruleConflict,
            injectionFlagged,
            aiInvocationId: result.invocation.id,
            model: result.invocation.model,
            promptVersion: result.invocation.promptVersion,
            schemaVersion: result.invocation.schemaVersion,
            confidence: data.confidence,
            rationale: data.rationale,
            reviewStatus: "unreviewed",
            acceptedDimensionsJson: null,
            reviewedBy: null,
            reviewedAt: null,
            createdBy: actor.userId as string,
            createdAt: nowOf(actor).toISOString(),
          };
          insertAssessment(tx, row);
          auditChange(
            tx,
            actor,
            "qualification.assessment.request",
            { type: "qualification_assessment", id: row.id },
            {
              qualification_id: context.q.id,
              ai_invocation_id: row.aiInvocationId,
              proposed: content.proposedFacts.length,
              dropped: content.dropped,
              rule_conflict: row.ruleConflict,
              injection_flagged: row.injectionFlagged,
            },
          );
          return this.dto(tx, row);
        });
      },
    );
  }

  list(actor: CatalogueActor, qualificationId: string): AssessmentDto[] {
    return audited(
      this.db,
      actor,
      "qualification.assessment.read.refused",
      "qualification",
      qualificationId,
      () => {
        requirePermission(actor, "qualification.read");
        return this.db.transaction((tx) => {
          qualificationOr404(tx, qualificationId);
          return listAssessments(tx, qualificationId).map((a) => this.dto(tx, a));
        });
      },
    );
  }

  /** Apply the chosen proposed values as hypothesised or unknown; never confirm. */
  accept(actor: CatalogueActor, id: string, raw: unknown): { qualificationId: string } {
    return audited(
      this.db,
      actor,
      "qualification.assessment.accept.refused",
      "qualification_assessment",
      id,
      () => {
        requirePermission(actor, "qualification.edit");
        const input = parseOrThrow(AcceptSchema, raw);
        return this.db.transaction((tx) => {
          const row = getAssessment(tx, id);
          if (!row) throw notFound("unknown_assessment", "draft");
          if (row.reviewStatus !== "unreviewed")
            throw refuse(409, ["assessment_reviewed"], "This draft was already reviewed.");
          if (factsChangedSince(tx, row.qualificationId, row.createdAt)) {
            throw refuse(
              409,
              ["assessment_out_of_date"],
              "A fact changed after this draft was made. Ask for a new one.",
            );
          }
          const content = JSON.parse(row.contentJson) as Content;
          const chosen = [...new Set(input.dimensions)];
          const items = chosen.map((d) => content.proposedFacts.find((p) => p.dimension === d));
          if (items.some((i) => i === undefined)) {
            throw refuse(
              422,
              ["dimension_not_proposed"],
              "The draft did not propose that dimension.",
            );
          }
          const q = qualificationOr404(tx, row.qualificationId);
          const heads = new Map(listFactHeads(tx, q.id).map((h) => [h.dimension, h]));
          const at = nowOf(actor);
          for (const item of items as AssessmentDraft["proposedFacts"]) {
            const head = getFactHead(
              tx,
              (heads.get(item.dimension as never) as { id: string }).id,
            )!;
            const current = listFactVersions(tx, head.id).find(
              (v) => v.versionNo === head.currentVersionNo,
            )!;
            const evidenceIds = this.evidenceFor(tx, actor, q.id, q.accountId, item);
            let value: Record<string, unknown> | undefined = item.value as
              Record<string, unknown> | undefined;
            if (
              item.status === "hypothesised" &&
              item.dimension === "problem" &&
              value &&
              "text" in value
            ) {
              const statementId = uuidv7();
              insertProblemStatement(tx, {
                id: statementId,
                qualificationId: q.id,
                revisionNo: listProblemStatements(tx, q.id).length + 1,
                statement: String(value["text"]).padEnd(10, "."),
                hypothesisId: null,
                findingId: null,
                recordedBy: actor.userId as string,
                recordedAt: at.toISOString(),
              });
              value = { problemStatementId: statementId };
            }
            this.facts.apply(tx, actor, head.id, {
              action: "record",
              status: item.status,
              ...(item.status === "hypothesised" ? { value, basis: item.basis } : {}),
              evidenceIds,
              ...(current.status !== "unknown"
                ? { changeReason: "Accepted from the assistant's draft" }
                : {}),
              lockNo: head.lockNo,
              viaAssessmentId: row.id,
            });
          }
          reviewAssessment(tx, id, {
            status: "accepted",
            dimensionsJson: JSON.stringify(chosen),
            by: actor.userId as string,
            at: at.toISOString(),
          });
          auditChange(
            tx,
            actor,
            "qualification.assessment.accept",
            { type: "qualification_assessment", id },
            {
              qualification_id: q.id,
              dimensions: chosen,
            },
          );
          return { qualificationId: q.id };
        });
      },
    );
  }

  dismiss(actor: CatalogueActor, id: string): AssessmentDto {
    return audited(
      this.db,
      actor,
      "qualification.assessment.dismiss.refused",
      "qualification_assessment",
      id,
      () => {
        requirePermission(actor, "qualification.edit");
        return this.db.transaction((tx) => {
          const row = getAssessment(tx, id);
          if (!row) throw notFound("unknown_assessment", "draft");
          if (row.reviewStatus !== "unreviewed")
            throw refuse(409, ["assessment_reviewed"], "This draft was already reviewed.");
          reviewAssessment(tx, id, {
            status: "dismissed",
            dimensionsJson: null,
            by: actor.userId as string,
            at: nowOf(actor).toISOString(),
          });
          auditChange(
            tx,
            actor,
            "qualification.assessment.dismiss",
            { type: "qualification_assessment", id },
            {
              qualification_id: row.qualificationId,
            },
          );
          return this.dto(tx, getAssessment(tx, id) as AssessmentRow);
        });
      },
    );
  }

  // ---- inside -------------------------------------------------------------------------------------

  /** What the model is given, and what the verifier checks it against. */
  private gather(tx: Tx, qualificationId: string) {
    const q = qualificationOr404(tx, qualificationId);
    const evaluation = this.evaluations.current(tx, q, null, new Date().toISOString());
    const evidence = evidenceFor(tx, q.accountId);
    const { facts } = factsForRules(tx, q.id);
    const heads = listFactHeads(tx, q.id);
    const findings = finalisedFindings(tx, q.workshopId);
    return {
      q,
      evaluationId: evaluation.id,
      sqlMet: evaluation.sqlMet,
      evidence: evidence.map((e) => ({ id: e.id, text: e.text })),
      factRefs: heads.map((h) => ({ id: h.id, dimension: h.dimension, status: h.status })),
      modelInput: {
        qualificationId: q.id,
        accountId: q.accountId,
        offerKey: q.offerId,
        facts: heads.map((h) => {
          const text = factText(facts[h.dimension]?.value ?? null);
          return { dimension: h.dimension, status: h.status, ...(text ? { text } : {}) };
        }),
        findings: findings ? JSON.stringify(findings.content).slice(0, 6000) : "",
        evidence: evidence.map((e) => ({
          id: e.id,
          topic: e.topic,
          status: e.status,
          text: e.text,
        })),
      },
    };
  }

  /** Make the supporting evidence of a proposal usable as qualification evidence (records and note excerpts). */
  private evidenceFor(
    tx: Tx,
    actor: CatalogueActor,
    qualificationId: string,
    _accountId: string,
    item: AssessmentDraft["proposedFacts"][number],
  ): string[] {
    const ids: string[] = [];
    const at = nowOf(actor);
    for (const evidenceRefId of item.evidenceIds) {
      const id = uuidv7();
      insertEvidence(tx, {
        id,
        qualificationId,
        kind: "record",
        evidenceRefId,
        note: null,
        source: null,
        statedByLabel: null,
        buyerSide: null,
        occurredOn: null,
        recordedBy: actor.userId as string,
        recordedAt: at.toISOString(),
      });
      ids.push(id);
    }
    for (const quote of item.noteQuotes) {
      if (quote.length < 10) continue;
      const id = uuidv7();
      insertEvidence(tx, {
        id,
        qualificationId,
        kind: "note",
        evidenceRefId: null,
        note: quote,
        source: "call",
        statedByLabel: "Operator notes (assistant draft)",
        buyerSide: 0,
        occurredOn: this.today(at),
        recordedBy: actor.userId as string,
        recordedAt: at.toISOString(),
      });
      ids.push(id);
    }
    return ids;
  }

  private auditRejected(actor: CatalogueActor, qualificationId: string, codes: string[]): void {
    this.db.transaction((tx) =>
      recordAudit(
        tx,
        {
          actorId: actor.userId,
          actorType: actor.actorType,
          action: "qualification.assessment.rejected",
          entityType: "qualification",
          entityId: qualificationId,
          outcome: "denied",
          after: { codes },
          correlationId: actor.correlationId,
        },
        () => nowOf(actor),
      ),
    );
  }

  private dto(tx: Tx, row: AssessmentRow): AssessmentDto {
    const content = JSON.parse(row.contentJson) as Content;
    return {
      id: row.id,
      qualificationId: row.qualificationId,
      verdict: row.verdict,
      confidence: row.confidence,
      rationale: row.rationale,
      reviewStatus: row.reviewStatus,
      ruleConflict: row.ruleConflict,
      injectionFlagged: row.injectionFlagged,
      outOfDate:
        row.reviewStatus === "unreviewed" &&
        factsChangedSince(tx, row.qualificationId, row.createdAt),
      model: row.model,
      promptVersion: row.promptVersion,
      schemaVersion: row.schemaVersion,
      items: content.proposedFacts,
      confirmedFactIds: content.confirmedFactIds,
      inferences: content.inferences,
      unknowns: content.unknowns,
      dropped: content.dropped,
      createdAt: row.createdAt,
    };
  }
}
