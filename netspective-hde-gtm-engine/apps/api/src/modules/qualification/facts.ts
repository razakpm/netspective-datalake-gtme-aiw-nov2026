import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  applyFactChange,
  type EvidenceInfo,
  type FactChangeResult,
  type FactSnapshot,
  type FactValue,
} from "@gtm/domain";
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
import { contactById } from "../contacts/index.js";
import { workshopForQualification } from "../workshops/index.js";
import { auditChange, notFound, qualificationOr404, refuse } from "./actor.js";
import type { EvaluationService } from "./evaluation.js";
import {
  emitEconomicBuyerIdentified,
  emitFundingPathConfirmed,
  emitProblemValidated,
} from "./events.js";
import {
  evidenceFacts,
  evidenceIdsOfQualification,
  getFactHead,
  getProblemStatement,
  insertFactVersion,
  listFactVersions,
  moveFactHead,
  type FactHeadRow,
  type FactVersionRow,
} from "./repository.js";
import { checkTexts, valueTexts } from "./text-check.js";
import { factDto, type FactDto } from "./views.js";

// Recording and confirming facts (feature 008, spec FR-002 to FR-009, FR-032). Recording saves a
// hypothesis, an unknown or (funding path) none; confirming is a separate act that needs the confirm right.
// Both go through the pure rules in packages/domain, write a new version with its evidence links, move the
// head, store a fresh evaluation and write the audit and outbox entries in one transaction. An AI or system
// actor holds no permission here, so neither can ever record or confirm.

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const common = {
  source: z.enum(["workshop", "call", "email"]).optional(),
  occurredOn: isoDate.optional(),
  evidenceIds: z.array(z.string().min(1).max(100)).max(10).optional(),
  value: z.record(z.string(), z.unknown()).optional(),
  changeReason: z.string().trim().min(3).max(300).optional(),
  lockNo: z.number().int().min(1),
};
export const RecordFactSchema = z
  .object({
    status: z.enum(["hypothesised", "unknown", "none"]),
    basis: z.string().trim().min(3).max(300).optional(),
    ...common,
  })
  .strict();
export const ConfirmFactSchema = z.object(common).strict();

const CONFIRMED_EVENT = {
  problem: emitProblemValidated,
  economic_buyer: emitEconomicBuyerIdentified,
  funding_path: emitFundingPathConfirmed,
} as const;

export interface ApplyInput {
  action: "record" | "confirm";
  status?: "hypothesised" | "unknown" | "none" | undefined;
  value?: Record<string, unknown> | undefined;
  basis?: string | undefined;
  source?: "workshop" | "call" | "email" | undefined;
  occurredOn?: string | undefined;
  evidenceIds?: string[] | undefined;
  changeReason?: string | undefined;
  lockNo: number;
  /** Set when the change comes from accepting an assistant draft. */
  viaAssessmentId?: string | undefined;
}

const toSnapshot = (head: FactHeadRow, version: FactVersionRow): FactSnapshot => ({
  status: version.status,
  value: version.valueJson ? (JSON.parse(version.valueJson) as FactValue) : null,
  source: version.source,
  occurredOn: version.occurredOn,
  versionNo: version.versionNo,
  lockNo: head.lockNo,
});

export class FactService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly evaluations: EvaluationService,
    private readonly today: (at: Date) => string,
  ) {}

  record(actor: CatalogueActor, factId: string, raw: unknown): FactDto {
    return this.change(actor, factId, "record", raw);
  }

  confirm(actor: CatalogueActor, factId: string, raw: unknown): FactDto {
    return this.change(actor, factId, "confirm", raw);
  }

  private change(
    actor: CatalogueActor,
    factId: string,
    action: "record" | "confirm",
    raw: unknown,
  ): FactDto {
    return audited(
      this.db,
      actor,
      `qualification.fact.${action}.refused`,
      "qualification_fact",
      factId,
      () => {
        requirePermission(
          actor,
          action === "confirm" ? "qualification.confirm" : "qualification.edit",
        );
        const input =
          action === "confirm"
            ? { action, ...parseOrThrow(ConfirmFactSchema, raw) }
            : { action, ...parseOrThrow(RecordFactSchema, raw) };
        const checked = input as ApplyInput & { basis?: string };
        checkTexts({
          basis: checked.basis,
          changeReason: checked.changeReason,
          ...valueTexts(checked.value),
        });
        return this.db.transaction((tx) => this.apply(tx, actor, factId, checked));
      },
    );
  }

  /** The shared path, also used when an assistant draft is accepted (as hypothesised or unknown only). */
  apply(tx: Tx, actor: CatalogueActor, factId: string, input: ApplyInput): FactDto {
    const head = getFactHead(tx, factId);
    if (!head) throw notFound("unknown_fact", "fact");
    const q = qualificationOr404(tx, head.qualificationId);
    const versions = listFactVersions(tx, head.id);
    const current = versions.find((v) => v.versionNo === head.currentVersionNo) as FactVersionRow;

    const ownEvidence = new Set(evidenceIdsOfQualification(tx, q.id));
    const evidenceIds = [...new Set(input.evidenceIds ?? [])];
    if (evidenceIds.some((id) => !ownEvidence.has(id))) {
      throw refuse(422, ["evidence_not_found"], "That evidence is not on this qualification.");
    }
    const evidence: EvidenceInfo[] = evidenceFacts(tx, evidenceIds).map((e) => ({
      id: e.id,
      buyerStatement: e.buyerStatement,
      flagged: e.flagged,
      removed: e.removed,
      contradicted: e.contradicted,
    }));
    const now = nowOf(actor);
    const workshop = workshopForQualification(tx, q.workshopId);
    const result: FactChangeResult = applyFactChange({
      action: input.action,
      dimension: head.dimension,
      current: toSnapshot(head, current),
      lockNo: input.lockNo,
      status: input.status,
      value: input.value,
      basis: input.basis,
      source: input.source,
      occurredOn: input.occurredOn,
      changeReason: input.changeReason,
      evidence,
      sessionDate: workshop?.sessionDate ?? null,
      today: this.today(now),
    });
    if (!result.ok) {
      const stale = result.codes.includes("stale_version");
      throw new CatalogueRefusal(
        stale ? 409 : 422,
        stale ? "Changed by someone else" : "Refused",
        result.codes,
        [],
        stale
          ? "Someone else changed this. Reload and try again."
          : "This change was refused. See the codes for why.",
      );
    }
    const next = result.next;
    this.checkReferences(tx, q.id, q.accountId, head, next.value);

    const at = now.toISOString();
    insertFactVersion(
      tx,
      {
        id: uuidv7(),
        factId: head.id,
        versionNo: next.versionNo,
        status: next.status,
        valueJson: next.value ? JSON.stringify(next.value) : null,
        source: next.source,
        occurredOn: next.occurredOn,
        basis: next.basis,
        changeReason: next.changeReason,
        viaAssessmentId: input.viaAssessmentId ?? null,
        recordedBy: actor.userId as string,
        recordedAt: at,
      },
      evidenceIds,
    );
    if (
      !moveFactHead(tx, head.id, head.lockNo, {
        status: next.status,
        versionNo: next.versionNo,
        at,
      })
    ) {
      throw new CatalogueRefusal(409, "Changed by someone else", ["stale_version"]);
    }
    auditChange(
      tx,
      actor,
      `qualification.fact.${input.action}`,
      { type: "qualification_fact", id: head.id },
      {
        qualification_id: q.id,
        dimension: head.dimension,
        version_no: next.versionNo,
        status: next.status,
        reset_by_value_change: next.resetByValueChange,
        via_assessment: input.viaAssessmentId !== undefined,
      },
      { status: head.status, version_no: head.currentVersionNo },
    );
    // The announcements: once per transition to confirmed, never on a re-confirmation.
    const emit = CONFIRMED_EVENT[head.dimension as keyof typeof CONFIRMED_EVENT];
    if (emit && next.status === "confirmed" && head.status !== "confirmed") {
      emit(tx, actor, { qualificationId: q.id, accountId: q.accountId, offerId: q.offerId });
    }
    this.evaluations.afterFactChange(tx, actor, q);
    return factDto(tx, getFactHead(tx, head.id) as FactHeadRow);
  }

  /** A problem fact points at a statement of this qualification; a named contact exists. */
  private checkReferences(
    tx: Tx,
    qualificationId: string,
    _accountId: string,
    head: FactHeadRow,
    value: FactValue | null,
  ): void {
    if (value && "problemStatementId" in value) {
      const statement = getProblemStatement(tx, value.problemStatementId);
      if (!statement || statement.qualificationId !== qualificationId) {
        throw refuse(
          422,
          ["problem_statement_not_found"],
          "That problem statement is not on this qualification.",
        );
      }
    }
    if (value && "contactId" in value && value.contactId && !contactById(tx, value.contactId)) {
      throw refuse(422, ["contact_not_found"], "That contact does not exist.");
    }
    void head;
  }
}
