import type { SqliteDatabase } from "@gtm/db";
import { FACT_ROWS } from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import {
  audited,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { workshopForQualification } from "../workshops/index.js";
import { auditChange, qualificationOr404, refuse } from "./actor.js";
import type { EvaluationService } from "./evaluation.js";
import {
  findingBelongsToWorkshop,
  hypothesisBelongsToAccount,
  insertFactHead,
  insertFactVersion,
  insertProblemStatement,
  insertQualification,
  listProblemStatements,
  qualificationForWorkshop,
  type ProblemStatementRow,
  type QualificationRow,
} from "./repository.js";
import { checkTexts } from "./text-check.js";

// Opening a qualification and the buyer's problem statement (feature 008, spec FR-001, FR-005). A
// qualification is opened for a workshop that has been held; it starts with eleven facts, all unknown, and
// sends nothing to anyone.

export const OpenSchema = z.object({ workshopId: z.string().min(1).max(100) }).strict();
export const ProblemStatementSchema = z
  .object({
    statement: z.string().trim().min(10).max(500),
    hypothesisId: z.string().min(1).max(100).optional(),
    findingId: z.string().min(1).max(100).optional(),
  })
  .strict();

const HELD_OR_LATER = new Set(["held", "findings_recorded", "closed"]);

export class QualificationService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly evaluations: EvaluationService,
  ) {}

  open(actor: CatalogueActor, raw: unknown): QualificationRow {
    return audited(this.db, actor, "qualification.open.refused", "qualification", null, () => {
      requirePermission(actor, "qualification.edit");
      const input = parseOrThrow(OpenSchema, raw);
      return this.db.transaction((tx) => {
        const workshop = workshopForQualification(tx, input.workshopId);
        if (!workshop) throw refuse(404, ["unknown_workshop"], "No such workshop.");
        if (!HELD_OR_LATER.has(workshop.state)) {
          throw refuse(
            409,
            ["workshop_not_ready"],
            "A qualification can be opened once the workshop has been held.",
          );
        }
        if (qualificationForWorkshop(tx, workshop.id)) {
          throw refuse(409, ["qualification_exists"], "This workshop already has a qualification.");
        }
        const at = nowOf(actor).toISOString();
        const by = actor.userId as string;
        const q: QualificationRow = {
          id: uuidv7(),
          workshopId: workshop.id,
          accountId: workshop.accountId,
          contactId: workshop.contactId,
          offerId: workshop.offerId,
          createdBy: by,
          createdAt: at,
        };
        insertQualification(tx, q);
        for (const dimension of FACT_ROWS) {
          const factId = uuidv7();
          insertFactHead(tx, {
            id: factId,
            qualificationId: q.id,
            dimension,
            status: "unknown",
            currentVersionNo: 1,
            lockNo: 1,
            updatedAt: at,
          });
          insertFactVersion(
            tx,
            {
              id: uuidv7(),
              factId,
              versionNo: 1,
              status: "unknown",
              valueJson: null,
              source: null,
              occurredOn: null,
              basis: null,
              changeReason: null,
              viaAssessmentId: null,
              recordedBy: by,
              recordedAt: at,
            },
            [],
          );
        }
        this.evaluations.afterFactChange(tx, actor, q);
        auditChange(
          tx,
          actor,
          "qualification.open",
          { type: "qualification", id: q.id },
          { workshop_id: q.workshopId, offer_id: q.offerId },
        );
        return q;
      });
    });
  }

  addProblemStatement(
    actor: CatalogueActor,
    qualificationId: string,
    raw: unknown,
  ): ProblemStatementRow {
    return audited(
      this.db,
      actor,
      "qualification.problem_statement.refused",
      "qualification",
      qualificationId,
      () => {
        requirePermission(actor, "qualification.edit");
        const input = parseOrThrow(ProblemStatementSchema, raw);
        checkTexts({ statement: input.statement });
        return this.db.transaction((tx) => {
          const q = qualificationOr404(tx, qualificationId);
          if (
            input.hypothesisId &&
            !hypothesisBelongsToAccount(tx, input.hypothesisId, q.accountId)
          ) {
            throw refuse(422, ["hypothesis_not_found"], "That hypothesis is not on this account.");
          }
          if (input.findingId && !findingBelongsToWorkshop(tx, input.findingId, q.workshopId)) {
            throw refuse(422, ["finding_not_found"], "That finding is not on this workshop.");
          }
          const row: ProblemStatementRow = {
            id: uuidv7(),
            qualificationId,
            revisionNo: listProblemStatements(tx, qualificationId).length + 1,
            statement: input.statement,
            hypothesisId: input.hypothesisId ?? null,
            findingId: input.findingId ?? null,
            recordedBy: actor.userId as string,
            recordedAt: nowOf(actor).toISOString(),
          };
          insertProblemStatement(tx, row);
          auditChange(
            tx,
            actor,
            "qualification.problem_statement.add",
            { type: "problem_statement", id: row.id },
            { qualification_id: qualificationId, revision_no: row.revisionNo },
          );
          return row;
        });
      },
    );
  }
}
