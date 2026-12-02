import type { SqliteDatabase, Tx } from "@gtm/db";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import {
  audited,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { checkSuppression, contactById } from "../contacts/index.js";
import { consentWithdrawn } from "../engagement/index.js";
import { finalisedFindings } from "../workshops/index.js";
import { qualificationOr404 } from "./actor.js";
import { evaluationDto, type EvaluationService, type EvaluationDto } from "./evaluation.js";
import {
  accountName,
  earlierQualificationIds,
  evaluatedRuleVersions,
  getFactHead,
  latestEvaluations,
  latestOutcomes,
  listFactHeads,
  listOutcomes,
  listProblemStatements,
  listQualifications,
  type OutcomeRow,
  type QualificationRow,
} from "./repository.js";
import { allEvidence, factDto, type EvidenceDto, type FactDto } from "./views.js";

// Read models of a qualification (feature 008, contracts/qualification.openapi.yaml). The ten dimensions
// with the budget owner shown inside the funding path, the stored rule result with each condition, the
// outcome history and the notices an operator must see. Reading never sends anything.

export const ListFilterSchema = z
  .object({
    offerId: z.string().min(1).max(100).optional(),
    sqlMet: z.enum(["true", "false"]).optional(),
    outcome: z.enum(["qualified", "not_qualified", "defer", "none"]).optional(),
  })
  .strict();

export type QualificationNotice =
  | "account_suppressed"
  | "contact_suppressed"
  | "consent_withdrawn"
  | "fact_needs_review"
  | "rule_version_changed";

export interface QualificationSummaryDto {
  id: string;
  workshopId: string;
  accountId: string;
  accountName?: string;
  offerId: string;
  offerKey: string;
  sqlMet: boolean;
  never: boolean;
  outcome: OutcomeRow["outcome"] | null;
  createdAt: string;
}

export interface OutcomeDto {
  id: string;
  outcome: OutcomeRow["outcome"];
  reasonKey: string | null;
  notes: string | null;
  revisitOn: string | null;
  changeReason: string | null;
  sqlMet: boolean;
  recordedBy: string;
  recordedAt: string;
}
export const outcomeDto = (o: OutcomeRow): OutcomeDto => ({
  id: o.id,
  outcome: o.outcome,
  reasonKey: o.reasonKey,
  notes: o.notes,
  revisitOn: o.revisitOn,
  changeReason: o.changeReason,
  sqlMet: o.sqlMet,
  recordedBy: o.recordedBy,
  recordedAt: o.recordedAt,
});

export interface QualificationDetailDto extends QualificationSummaryDto {
  contactId: string;
  facts: FactDto[];
  /** Every piece of evidence on this qualification, linked to a fact or not. */
  evidence: EvidenceDto[];
  fundingPath: {
    status: string;
    category: string | null;
    budgetOwner: FactDto;
    signalContext: { signalId: string; summary: string }[];
  };
  problemStatements: {
    id: string;
    revisionNo: number;
    statement: string;
    hypothesisId: string | null;
    findingId: string | null;
    recordedAt: string;
  }[];
  evaluation: EvaluationDto;
  outcomes: OutcomeDto[];
  earlierQualificationIds: string[];
  notices: QualificationNotice[];
  /** Offer 6 only: the workshop's draft Input Audit scope, to start a scope request from. */
  suggestedScope?: { useCase: string; sources: string[] };
}

/** Funding signals of an account, for display as context only; they never set a status. */
export type FundingSignals = (
  tx: Tx,
  accountId: string,
  now: Date,
) => { signalId: string; summary: string }[];

export class QualificationReader {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly evaluations: EvaluationService,
    private readonly fundingSignals: FundingSignals = () => [],
  ) {}

  list(actor: CatalogueActor, rawFilter: unknown = {}): QualificationSummaryDto[] {
    return audited(this.db, actor, "qualification.read.refused", "qualification", null, () => {
      requirePermission(actor, "qualification.read");
      const filter = parseOrThrow(ListFilterSchema, rawFilter ?? {});
      return this.db.transaction((tx) => {
        const evaluations = latestEvaluations(tx);
        const outcomes = latestOutcomes(tx);
        return listQualifications(tx, { offerId: filter.offerId })
          .map((q) => this.summary(tx, q, evaluations.get(q.id), outcomes.get(q.id)))
          .filter((s) => filter.sqlMet === undefined || s.sqlMet === (filter.sqlMet === "true"))
          .filter(
            (s) =>
              filter.outcome === undefined ||
              (filter.outcome === "none" ? s.outcome === null : s.outcome === filter.outcome),
          );
      });
    });
  }

  detail(actor: CatalogueActor, id: string): QualificationDetailDto {
    return audited(this.db, actor, "qualification.read.refused", "qualification", id, () => {
      requirePermission(actor, "qualification.read");
      return this.db.transaction((tx) => this.build(tx, actor, id));
    });
  }

  /** Also used by the services that change a qualification and return its new state. */
  build(tx: Tx, actor: CatalogueActor, id: string): QualificationDetailDto {
    const q = qualificationOr404(tx, id);
    const at = nowOf(actor).toISOString();
    const evaluation = this.evaluations.current(tx, q, actor.userId, at);
    const outcomes = listOutcomes(tx, q.id);
    const heads = listFactHeads(tx, q.id);
    const dtos = heads.map((h) => factDto(tx, h));
    const byDimension = new Map(dtos.map((f) => [f.dimension, f]));
    const budgetOwner = byDimension.get("budget_owner") as FactDto;
    const funding = byDimension.get("funding_path") as FactDto;
    const facts = dtos.filter((f) => f.dimension !== "budget_owner");
    const fundingValue = funding.value as { category?: string } | undefined;
    const summary = this.summary(tx, q, evaluation, outcomes.at(-1));
    const suggested =
      q.offerId === "offer-6" ? finalisedFindings(tx, q.workshopId)?.inputAuditScope : null;
    return {
      ...summary,
      contactId: q.contactId,
      facts,
      evidence: allEvidence(tx, q.id),
      fundingPath: {
        status: funding.status,
        category: fundingValue?.category ?? null,
        budgetOwner,
        signalContext: this.fundingSignals(tx, q.accountId, nowOf(actor)),
      },
      problemStatements: listProblemStatements(tx, q.id).map((p) => ({
        id: p.id,
        revisionNo: p.revisionNo,
        statement: p.statement,
        hypothesisId: p.hypothesisId,
        findingId: p.findingId,
        recordedAt: p.recordedAt,
      })),
      evaluation: evaluationDto(tx, evaluation),
      outcomes: outcomes.map(outcomeDto),
      earlierQualificationIds: earlierQualificationIds(tx, q),
      notices: this.notices(tx, q, dtos),
      ...(suggested ? { suggestedScope: suggested } : {}),
    };
  }

  factOf(tx: Tx, factId: string): FactDto | undefined {
    const head = getFactHead(tx, factId);
    return head ? factDto(tx, head) : undefined;
  }

  private summary(
    tx: Tx,
    q: QualificationRow,
    evaluation: Parameters<typeof evaluationDto>[1] | undefined,
    outcome: OutcomeRow | undefined,
  ): QualificationSummaryDto {
    const dto = evaluation ? evaluationDto(tx, evaluation) : undefined;
    const name = accountName(tx, q.accountId);
    return {
      id: q.id,
      workshopId: q.workshopId,
      accountId: q.accountId,
      ...(name ? { accountName: name } : {}),
      offerId: q.offerId,
      offerKey: q.offerId,
      sqlMet: dto?.sqlMet ?? false,
      never: dto?.never ?? false,
      outcome: outcome?.outcome ?? null,
      createdAt: q.createdAt,
    };
  }

  /** What an operator must know before contacting anyone. Nothing here contacts anyone. */
  private notices(tx: Tx, q: QualificationRow, facts: FactDto[]): QualificationNotice[] {
    const notices: QualificationNotice[] = [];
    if (checkSuppression(tx, { accountId: q.accountId }).suppressed)
      notices.push("account_suppressed");
    const contact = contactById(tx, q.contactId);
    const emailHash = contact?.emailHash ?? null;
    if (checkSuppression(tx, { contactId: q.contactId, emailHash }).suppressed) {
      notices.push("contact_suppressed");
    }
    if (consentWithdrawn(tx, { contactId: q.contactId, emailHash }))
      notices.push("consent_withdrawn");
    if (facts.some((f) => f.needsReview)) notices.push("fact_needs_review");
    if (evaluatedRuleVersions(tx, q.id) > 1) notices.push("rule_version_changed");
    return notices;
  }
}
