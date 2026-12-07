import type { SqliteDatabase } from "@gtm/db";
import { scopingStatus } from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import {
  audited,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { heldWorkshopsForOffer, workshopForQualification } from "../workshops/index.js";
import { auditChange, qualificationOr404, refuse } from "./actor.js";
import { emitScopingCallRecorded } from "./events.js";
import {
  accountName,
  hasScopingCall,
  insertScopingCall,
  listOutcomes,
  qualificationForWorkshop,
} from "./repository.js";
import { checkTexts } from "./text-check.js";

// The Offer 6 scoping-call target (feature 008, spec FR-027). A reminder on screen, never a message. The
// five-business-day target and the two-day "approaching" window are hypotheses held in configuration.

export const ScopingCallSchema = z
  .object({
    calledOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    attendees: z.string().trim().min(2).max(200),
    note: z.string().trim().max(300).optional(),
  })
  .strict();

export interface DueItemDto {
  workshopId: string;
  accountId: string;
  accountName?: string;
  qualificationId: string | null;
  sessionDate: string;
  dueOn: string;
  overdueBusinessDays: number;
  approaching: boolean;
  targetBusinessDays: number;
}

export interface ScopingSettings {
  targetBusinessDays: number;
  approachingDays: number;
}

export class ScopingService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly settings: ScopingSettings,
    private readonly today: (at: Date) => string,
  ) {}

  /** The configured target (a hypothesis), for display next to the list. */
  get targetBusinessDays(): number {
    return this.settings.targetBusinessDays;
  }

  /** The configured "approaching" window (a hypothesis), for display next to the list. */
  get approachingDays(): number {
    return this.settings.approachingDays;
  }

  recordCall(
    actor: CatalogueActor,
    qualificationId: string,
    raw: unknown,
  ): { id: string; calledOn: string } {
    return audited(
      this.db,
      actor,
      "qualification.scoping_call.refused",
      "qualification",
      qualificationId,
      () => {
        requirePermission(actor, "qualification.edit");
        const input = parseOrThrow(ScopingCallSchema, raw);
        checkTexts({ attendees: input.attendees, note: input.note });
        return this.db.transaction((tx) => {
          const q = qualificationOr404(tx, qualificationId);
          if (q.offerId !== "offer-6") {
            throw refuse(
              422,
              ["scoping_not_applicable"],
              "A scoping-call target applies to Offer 6 workshops only.",
            );
          }
          const workshop = workshopForQualification(tx, q.workshopId);
          const now = nowOf(actor);
          if (
            input.calledOn > this.today(now) ||
            (workshop?.sessionDate && input.calledOn < workshop.sessionDate)
          ) {
            throw refuse(
              422,
              ["date_invalid"],
              "The call date is before the workshop or in the future.",
            );
          }
          const id = uuidv7();
          insertScopingCall(tx, {
            id,
            qualificationId,
            calledOn: input.calledOn,
            attendees: input.attendees,
            note: input.note ?? null,
            recordedBy: actor.userId as string,
            recordedAt: now.toISOString(),
          });
          auditChange(
            tx,
            actor,
            "qualification.scoping_call.record",
            { type: "scoping_call", id },
            {
              qualification_id: qualificationId,
            },
          );
          emitScopingCallRecorded(tx, actor, {
            scopingCallId: id,
            qualificationId,
            accountId: q.accountId,
          });
          return { id, calledOn: input.calledOn };
        });
      },
    );
  }

  /** Offer 6 workshops held or later with no scoping call and no outcome, nearest due date first. */
  due(actor: CatalogueActor): DueItemDto[] {
    return audited(this.db, actor, "qualification.scoping_due.refused", "workshop", null, () => {
      requirePermission(actor, "qualification.read");
      return this.db.transaction((tx) => {
        const today = this.today(nowOf(actor));
        const items: DueItemDto[] = [];
        for (const w of heldWorkshopsForOffer(tx, "offer-6")) {
          if (!w.sessionDate) continue;
          const q = qualificationForWorkshop(tx, w.id);
          const cleared = q ? hasScopingCall(tx, q.id) || listOutcomes(tx, q.id).length > 0 : false;
          const status = scopingStatus({
            sessionDate: w.sessionDate,
            today,
            cleared,
            targetDays: this.settings.targetBusinessDays,
            approachingDays: this.settings.approachingDays,
          });
          if (!status) continue;
          const name = accountName(tx, w.accountId);
          items.push({
            workshopId: w.id,
            accountId: w.accountId,
            ...(name ? { accountName: name } : {}),
            qualificationId: q?.id ?? null,
            sessionDate: w.sessionDate,
            ...status,
            targetBusinessDays: this.settings.targetBusinessDays,
          });
        }
        return items.sort((a, b) => a.dueOn.localeCompare(b.dueOn));
      });
    });
  }
}
