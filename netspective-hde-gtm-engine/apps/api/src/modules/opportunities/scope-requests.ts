import type { SqliteDatabase, Tx } from "@gtm/db";
import { blocksScope, validateScope, type ScopeContent } from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import {
  audited,
  CatalogueRefusal,
  guardFreeText,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { recordAudit } from "../audit/index.js";
import { paidEngagementType } from "../offers/index.js";
import {
  currentOutcome,
  qualificationRecord,
  type EvaluationService,
} from "../qualification/index.js";
import { emitScopeRequested } from "./events.js";
import {
  getScopeRequest,
  insertRevision,
  insertScopeRequest,
  listRevisions,
  listScopeRequests,
  moveRevision,
  openRequestFor,
  withdrawRow,
  type RevisionRow,
  type ScopeRequestRow,
} from "./repository.js";

// Scope requests for a paid engagement (feature 008, spec FR-020 to FR-024, research R-09, R-10). Created
// only while the qualification is sales-qualified and its latest outcome does not block; one open request
// per qualification; every change a new revision with a reason. There is no price, staffing, service-level
// or warranty field, and creating one sends nothing and commits Netspective to nothing.

const refuse = (status: number, codes: string[], detail: string) =>
  new CatalogueRefusal(status, "Refused", codes, [], detail);

export const CreateScopeSchema = z
  .object({
    qualificationId: z.string().min(1).max(100),
    engagementTypeKey: z.string().min(1).max(60),
  })
  .passthrough();
export const ReviseScopeSchema = z
  .object({ changeReason: z.string().trim().min(3).max(300), lockNo: z.number().int().min(1) })
  .passthrough();
export const WithdrawSchema = z
  .object({ reason: z.string().trim().min(3).max(300), lockNo: z.number().int().min(1) })
  .strict();
export const ScopeListSchema = z
  .object({
    qualificationId: z.string().min(1).max(100).optional(),
    state: z.enum(["requested", "withdrawn"]).optional(),
  })
  .strict();

export interface ScopeRevisionDto extends ScopeContent {
  revisionNo: number;
  changeReason: string | null;
  editedBy: string;
  editedAt: string;
}
export interface ScopeRequestDto {
  id: string;
  qualificationId: string;
  workshopId: string;
  accountId: string;
  offerId: string;
  engagementTypeKey: string;
  state: "requested" | "withdrawn";
  supported: boolean;
  notice: "no_longer_supported" | null;
  currentRevisionNo: number;
  lockNo: number;
  withdrawReason: string | null;
  revisions: ScopeRevisionDto[];
  createdAt: string;
}

const revisionDto = (r: RevisionRow): ScopeRevisionDto => ({
  revisionNo: r.revisionNo,
  formats: JSON.parse(r.formatsJson) as string[],
  sources: JSON.parse(r.sourcesJson) as string[],
  senders: JSON.parse(r.sendersJson) as string[],
  useCase: r.useCase,
  environment: r.environment,
  changeReason: r.changeReason,
  editedBy: r.editedBy,
  editedAt: r.editedAt,
});

const scopeTexts = (c: Record<string, unknown>): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const key of ["useCase", "environment"]) {
    if (typeof c[key] === "string") out[key] = c[key] as string;
  }
  for (const key of ["formats", "sources", "senders"]) {
    const list = c[key];
    if (Array.isArray(list))
      list.forEach((v, i) => typeof v === "string" && (out[`${key}.${i}`] = v));
  }
  return out;
};

export class ScopeRequestService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly evaluations: EvaluationService,
  ) {}

  create(actor: CatalogueActor, raw: unknown): ScopeRequestDto {
    return audited(this.db, actor, "scope_request.create.refused", "scope_request", null, () => {
      requirePermission(actor, "scope.requests.edit");
      const { qualificationId, engagementTypeKey, ...content } = parseOrThrow(
        CreateScopeSchema,
        raw,
      );
      guardFreeText(scopeTexts(content));
      return this.db.transaction((tx) => {
        const q = qualificationRecord(tx, qualificationId);
        if (!q) throw refuse(404, ["unknown_qualification"], "No such qualification.");
        const type = paidEngagementType(tx, engagementTypeKey);
        if (!type) throw refuse(422, ["engagement_type_unknown"], "No such engagement type.");
        const checked = validateScope(engagementTypeKey, q.offerId, content);
        if (!checked.ok)
          throw refuse(422, checked.codes, "That scope was refused. See the codes for why.");
        if (!type.active)
          throw refuse(422, ["engagement_type_inactive"], "That engagement type is not active.");
        const now = nowOf(actor);
        const evaluation = this.evaluations.current(tx, q, actor.userId, now.toISOString());
        if (!evaluation.sqlMet) {
          const unmet = (JSON.parse(evaluation.conditionsJson) as { key: string; met: boolean }[])
            .filter((c) => !c.met)
            .map((c) => c.key);
          throw refuse(
            422,
            ["not_sales_qualified", ...unmet],
            "This account is not sales-qualified.",
          );
        }
        if (blocksScope(currentOutcome(tx, q.id))) {
          throw refuse(409, ["outcome_blocks"], "The latest outcome is not qualified or defer.");
        }
        if (openRequestFor(tx, q.id)) {
          throw refuse(
            409,
            ["scope_request_open"],
            "This qualification already has an open scope request.",
          );
        }
        const at = now.toISOString();
        const by = actor.userId as string;
        const request: ScopeRequestRow = {
          id: uuidv7(),
          qualificationId: q.id,
          workshopId: q.workshopId,
          accountId: q.accountId,
          offerId: q.offerId,
          engagementTypeKey,
          state: "requested",
          currentRevisionNo: 1,
          lockNo: 1,
          createdBy: by,
          createdAt: at,
          withdrawnBy: null,
          withdrawnAt: null,
          withdrawReason: null,
        };
        insertScopeRequest(tx, request);
        this.addRevision(tx, request.id, 1, checked.value, null, evaluation.id, by, at);
        this.audit(tx, actor, "scope_request.create", request.id, {
          qualification_id: q.id,
          engagement_type: engagementTypeKey,
          rule_version_no: evaluation.ruleVersionNo,
        });
        emitScopeRequested(tx, actor, {
          scopeRequestId: request.id,
          qualificationId: q.id,
          offerId: q.offerId,
          engagementTypeKey,
        });
        return this.dto(tx, request.id);
      });
    });
  }

  revise(actor: CatalogueActor, id: string, raw: unknown): ScopeRequestDto {
    return audited(this.db, actor, "scope_request.revise.refused", "scope_request", id, () => {
      requirePermission(actor, "scope.requests.edit");
      const { changeReason, lockNo, ...content } = parseOrThrow(ReviseScopeSchema, raw);
      guardFreeText({ changeReason, ...scopeTexts(content) });
      return this.db.transaction((tx) => {
        const request = this.open(tx, id);
        const now = nowOf(actor);
        if (!this.supported(tx, request, actor, now)) {
          throw refuse(
            409,
            ["not_supported"],
            "The qualification no longer supports this request.",
          );
        }
        const checked = validateScope(request.engagementTypeKey, request.offerId, content);
        if (!checked.ok)
          throw refuse(422, checked.codes, "That scope was refused. See the codes for why.");
        const q = qualificationRecord(tx, request.qualificationId);
        const evaluation = this.evaluations.current(tx, q!, actor.userId, now.toISOString());
        const revisionNo = request.currentRevisionNo + 1;
        if (!moveRevision(tx, id, lockNo, revisionNo)) {
          throw refuse(409, ["stale_version"], "Someone else changed this. Reload and try again.");
        }
        this.addRevision(
          tx,
          id,
          revisionNo,
          checked.value,
          changeReason,
          evaluation.id,
          actor.userId as string,
          now.toISOString(),
        );
        this.audit(tx, actor, "scope_request.revise", id, { revision_no: revisionNo });
        return this.dto(tx, id);
      });
    });
  }

  withdraw(actor: CatalogueActor, id: string, raw: unknown): ScopeRequestDto {
    return audited(this.db, actor, "scope_request.withdraw.refused", "scope_request", id, () => {
      requirePermission(actor, "scope.requests.edit");
      const input = parseOrThrow(WithdrawSchema, raw);
      guardFreeText({ reason: input.reason });
      return this.db.transaction((tx) => {
        this.open(tx, id);
        const now = nowOf(actor);
        if (
          !withdrawRow(tx, id, input.lockNo, {
            by: actor.userId as string,
            at: now.toISOString(),
            reason: input.reason,
          })
        ) {
          throw refuse(409, ["stale_version"], "Someone else changed this. Reload and try again.");
        }
        this.audit(tx, actor, "scope_request.withdraw", id, {});
        return this.dto(tx, id);
      });
    });
  }

  list(actor: CatalogueActor, rawFilter: unknown = {}): ScopeRequestDto[] {
    return audited(this.db, actor, "scope_request.read.refused", "scope_request", null, () => {
      requirePermission(actor, "qualification.read");
      const filter = parseOrThrow(ScopeListSchema, rawFilter ?? {});
      return this.db.transaction((tx) =>
        listScopeRequests(tx, filter).map((r) => this.dto(tx, r.id, actor)),
      );
    });
  }

  get(actor: CatalogueActor, id: string): ScopeRequestDto {
    return audited(this.db, actor, "scope_request.read.refused", "scope_request", id, () => {
      requirePermission(actor, "qualification.read");
      return this.db.transaction((tx) => {
        if (!getScopeRequest(tx, id))
          throw refuse(404, ["unknown_scope_request"], "No such scope request.");
        return this.dto(tx, id, actor);
      });
    });
  }

  // ---- inside -------------------------------------------------------------------------------------

  private open(tx: Tx, id: string): ScopeRequestRow {
    const request = getScopeRequest(tx, id);
    if (!request) throw refuse(404, ["unknown_scope_request"], "No such scope request.");
    if (request.state === "withdrawn")
      throw refuse(409, ["withdrawn"], "This request was withdrawn.");
    return request;
  }

  /** Supported while the qualification is sales-qualified and the latest outcome does not block. */
  private supported(tx: Tx, request: ScopeRequestRow, actor: CatalogueActor, now: Date): boolean {
    const q = qualificationRecord(tx, request.qualificationId);
    if (!q) return false;
    const evaluation = this.evaluations.current(tx, q, actor.userId, now.toISOString());
    return evaluation.sqlMet && !blocksScope(currentOutcome(tx, q.id));
  }

  private addRevision(
    tx: Tx,
    scopeRequestId: string,
    revisionNo: number,
    c: ScopeContent,
    changeReason: string | null,
    evaluationId: string,
    by: string,
    at: string,
  ): void {
    insertRevision(tx, {
      id: uuidv7(),
      scopeRequestId,
      revisionNo,
      formatsJson: JSON.stringify(c.formats),
      sourcesJson: JSON.stringify(c.sources),
      sendersJson: JSON.stringify(c.senders),
      useCase: c.useCase,
      environment: c.environment,
      changeReason,
      evaluationId,
      editedBy: by,
      editedAt: at,
    });
  }

  private dto(tx: Tx, id: string, actor?: CatalogueActor): ScopeRequestDto {
    const r = getScopeRequest(tx, id) as ScopeRequestRow;
    const supported =
      r.state === "requested"
        ? this.supported(
            tx,
            r,
            actor ?? { userId: null, actorType: "system", correlationId: null, permissions: [] },
            actor ? nowOf(actor) : new Date(),
          )
        : false;
    return {
      id: r.id,
      qualificationId: r.qualificationId,
      workshopId: r.workshopId,
      accountId: r.accountId,
      offerId: r.offerId,
      engagementTypeKey: r.engagementTypeKey,
      state: r.state,
      supported,
      notice: r.state === "requested" && !supported ? "no_longer_supported" : null,
      currentRevisionNo: r.currentRevisionNo,
      lockNo: r.lockNo,
      withdrawReason: r.withdrawReason,
      revisions: listRevisions(tx, id).map(revisionDto),
      createdAt: r.createdAt,
    };
  }

  private audit(
    tx: Tx,
    actor: CatalogueActor,
    action: string,
    id: string,
    after: Record<string, unknown>,
  ) {
    recordAudit(
      tx,
      {
        actorId: actor.userId,
        actorType: actor.actorType,
        action,
        entityType: "scope_request",
        entityId: id,
        outcome: "success",
        after,
        correlationId: actor.correlationId,
      },
      () => nowOf(actor),
    );
  }
}
