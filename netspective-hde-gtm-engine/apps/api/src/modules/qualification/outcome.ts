import type { SqliteDatabase } from "@gtm/db";
import { validateOutcome } from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import {
  audited,
  CatalogueRefusal,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { auditChange, qualificationOr404 } from "./actor.js";
import type { EvaluationService } from "./evaluation.js";
import { emitQualificationUpdated } from "./events.js";
import { insertOutcome, listOutcomes, type OutcomeRow } from "./repository.js";
import { outcomeDto, type OutcomeDto } from "./read.js";
import { checkTexts } from "./text-check.js";

// The outcome of a qualification (feature 008, spec FR-025, FR-026). Append-only; the latest entry is the
// current one. `qualified` is possible only while the stored evaluation says sales-qualified, so no
// person's opinion and no draft can override the rules. Recording an outcome needs the confirm right.

export const OutcomeSchema = z
  .object({
    outcome: z.string(),
    reasonKey: z.string().optional(),
    notes: z.string().trim().min(3).max(500).optional(),
    revisitOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    changeReason: z.string().trim().min(3).max(300).optional(),
  })
  .strict();

export class OutcomeService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly evaluations: EvaluationService,
    private readonly today: (at: Date) => string,
  ) {}

  record(actor: CatalogueActor, qualificationId: string, raw: unknown): OutcomeDto {
    return audited(
      this.db,
      actor,
      "qualification.outcome.refused",
      "qualification",
      qualificationId,
      () => {
        requirePermission(actor, "qualification.confirm");
        const input = parseOrThrow(OutcomeSchema, raw);
        checkTexts({ notes: input.notes, changeReason: input.changeReason });
        return this.db.transaction((tx) => {
          const q = qualificationOr404(tx, qualificationId);
          const now = nowOf(actor);
          const evaluation = this.evaluations.current(tx, q, actor.userId, now.toISOString());
          const prior = listOutcomes(tx, q.id);
          const checked = validateOutcome(input, {
            sqlMet: evaluation.sqlMet,
            priorOutcomes: prior.length,
            today: this.today(now),
          });
          if (!checked.ok) {
            throw new CatalogueRefusal(
              422,
              "Refused",
              checked.codes,
              [],
              "That outcome was refused. See the codes for why.",
            );
          }
          const v = checked.value;
          const row: OutcomeRow = {
            id: uuidv7(),
            qualificationId: q.id,
            outcome: v.outcome,
            reasonKey: v.reasonKey,
            notes: v.notes,
            revisitOn: v.revisitOn,
            evaluationId: evaluation.id,
            sqlMet: evaluation.sqlMet,
            changeReason: v.changeReason,
            recordedBy: actor.userId as string,
            recordedAt: now.toISOString(),
          };
          insertOutcome(tx, row);
          auditChange(
            tx,
            actor,
            "qualification.outcome.record",
            { type: "qualification_outcome", id: row.id },
            {
              qualification_id: q.id,
              outcome: row.outcome,
              reason_key: row.reasonKey,
              sql_met: row.sqlMet,
            },
            { outcome: prior.at(-1)?.outcome ?? null },
          );
          emitQualificationUpdated(tx, actor, {
            qualificationId: q.id,
            offerId: q.offerId,
            sqlMet: row.sqlMet,
            outcome: row.outcome,
            ruleVersionNo: evaluation.ruleVersionNo,
          });
          return outcomeDto(row);
        });
      },
    );
  }
}
