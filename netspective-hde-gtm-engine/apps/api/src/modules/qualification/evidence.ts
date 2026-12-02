import type { SqliteDatabase } from "@gtm/db";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import {
  audited,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { auditChange, notFound, qualificationOr404, refuse } from "./actor.js";
import {
  evidenceFacts,
  evidenceRecordOfAccount,
  getEvidence,
  insertEvidence,
  insertEvidenceFlag,
  type EvidenceRow,
} from "./repository.js";
import { checkTexts } from "./text-check.js";
import { evidenceDto, type EvidenceDto } from "./views.js";

// Evidence behind a fact (feature 008, spec FR-003, FR-007, research R-03). Two kinds: a record (an existing
// evidence reference of the same account) and a note typed here with its source, date and who said it, and
// the recorder's attestation that a person at the buyer organisation said it. Neither is ever edited.
// A flag marks evidence as contradicted; it never changes a status.

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const EvidenceSchema = z
  .object({
    kind: z.enum(["record", "note"]),
    evidenceRefId: z.string().min(1).max(100).optional(),
    note: z.string().trim().min(10).max(500).optional(),
    source: z.enum(["workshop", "call", "email"]).optional(),
    statedByLabel: z.string().trim().min(2).max(120).optional(),
    buyerSide: z.boolean().optional(),
    occurredOn: isoDate.optional(),
  })
  .strict();
export const FlagSchema = z.object({ reason: z.string().trim().min(3).max(300) }).strict();

export class EvidenceService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly today: (at: Date) => string,
  ) {}

  add(actor: CatalogueActor, qualificationId: string, raw: unknown): EvidenceDto {
    return audited(
      this.db,
      actor,
      "qualification.evidence.add.refused",
      "qualification",
      qualificationId,
      () => {
        requirePermission(actor, "qualification.edit");
        const input = parseOrThrow(EvidenceSchema, raw);
        if (input.kind === "note") {
          checkTexts({ note: input.note, statedByLabel: input.statedByLabel });
        }
        return this.db.transaction((tx) => {
          const q = qualificationOr404(tx, qualificationId);
          const now = nowOf(actor);
          const base = {
            id: uuidv7(),
            qualificationId,
            recordedBy: actor.userId as string,
            recordedAt: now.toISOString(),
          };
          let row: EvidenceRow;
          if (input.kind === "record") {
            if (!input.evidenceRefId) {
              throw refuse(422, ["evidence_ref_required"], "Name the evidence record.");
            }
            if (!evidenceRecordOfAccount(tx, input.evidenceRefId, q.accountId)) {
              throw refuse(422, ["evidence_not_found"], "That evidence is not on this account.");
            }
            row = {
              ...base,
              kind: "record",
              evidenceRefId: input.evidenceRefId,
              note: null,
              source: null,
              statedByLabel: null,
              buyerSide: null,
              occurredOn: null,
            };
          } else {
            const missing = (
              ["note", "source", "statedByLabel", "buyerSide", "occurredOn"] as const
            ).filter((k) => input[k] === undefined);
            if (missing.length > 0) {
              throw refuse(
                422,
                ["note_incomplete"],
                "A note needs its text, source, date, who said it and whether the buyer side said it.",
              );
            }
            if ((input.occurredOn as string) > this.today(now)) {
              throw refuse(422, ["date_invalid"], "The date cannot be in the future.");
            }
            row = {
              ...base,
              kind: "note",
              evidenceRefId: null,
              note: input.note as string,
              source: input.source as EvidenceRow["source"],
              statedByLabel: input.statedByLabel as string,
              buyerSide: input.buyerSide ? 1 : 0,
              occurredOn: input.occurredOn as string,
            };
          }
          insertEvidence(tx, row);
          auditChange(
            tx,
            actor,
            "qualification.evidence.add",
            { type: "qualification_evidence", id: row.id },
            { qualification_id: qualificationId, kind: row.kind, buyer_side: row.buyerSide },
          );
          return evidenceDto(evidenceFacts(tx, [row.id])[0]!);
        });
      },
    );
  }

  flag(actor: CatalogueActor, evidenceId: string, raw: unknown): EvidenceDto {
    return audited(
      this.db,
      actor,
      "qualification.evidence.flag.refused",
      "qualification_evidence",
      evidenceId,
      () => {
        requirePermission(actor, "qualification.edit");
        const input = parseOrThrow(FlagSchema, raw);
        checkTexts({ reason: input.reason });
        return this.db.transaction((tx) => {
          const evidence = getEvidence(tx, evidenceId);
          if (!evidence) throw notFound("unknown_evidence", "evidence");
          insertEvidenceFlag(tx, {
            id: uuidv7(),
            evidenceId,
            reason: input.reason,
            flaggedBy: actor.userId as string,
            flaggedAt: nowOf(actor).toISOString(),
          });
          auditChange(
            tx,
            actor,
            "qualification.evidence.flag",
            { type: "qualification_evidence", id: evidenceId },
            { qualification_id: evidence.qualificationId },
          );
          return evidenceDto(evidenceFacts(tx, [evidenceId])[0]!);
        });
      },
    );
  }
}
