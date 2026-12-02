import type { SqliteDatabase } from "@gtm/db";
import { evaluateQualification, validateRuleContent, type RuleContent } from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import {
  audited,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { offerFacts } from "../offers/index.js";
import { auditChange, notFound, refuse } from "./actor.js";
import {
  approveRuleRow,
  getRule,
  insertRule,
  latestApprovedRule,
  listRules,
  nextRuleVersionNo,
  type RuleRow,
} from "./repository.js";
import { checkTexts } from "./text-check.js";

// The rule set as versioned data over four conditions that code owns (feature 008, spec FR-012, FR-014,
// research R-05). A change is proposed by one person and approved by a different person holding the right
// to approve; an approved version never changes; Offer 5 and an unknown condition are refused on proposal.

export const ProposeRulesSchema = z
  .object({
    content: z.record(z.string(), z.unknown()),
    rationale: z.string().trim().min(10).max(500),
  })
  .strict();
export const AnswerQuerySchema = z.object({ offerId: z.string().min(1).max(100) }).strict();

export interface SqlRuleDto {
  id: string;
  versionNo: number;
  content: RuleContent;
  rationale: string;
  status: "proposed" | "approved";
  proposedBy: string;
  proposedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
}
const dto = (r: RuleRow): SqlRuleDto => ({
  id: r.id,
  versionNo: r.versionNo,
  content: JSON.parse(r.contentJson) as RuleContent,
  rationale: r.rationale,
  status: r.status,
  proposedBy: r.proposedBy,
  proposedAt: r.proposedAt,
  approvedBy: r.approvedBy,
  approvedAt: r.approvedAt,
});

export interface SqlAnswerDto {
  offerId: string;
  offerKey: string;
  sqlMet: false;
  never: boolean;
  reason: string;
  conditions: string[];
}

export class RuleService {
  constructor(private readonly db: SqliteDatabase) {}

  list(actor: CatalogueActor): SqlRuleDto[] {
    return audited(this.db, actor, "qualification.rules.read.refused", "sql_rule", null, () => {
      requirePermission(actor, "qualification.read");
      return this.db.transaction((tx) => listRules(tx).map(dto));
    });
  }

  propose(actor: CatalogueActor, raw: unknown): SqlRuleDto {
    return audited(this.db, actor, "qualification.rules.propose.refused", "sql_rule", null, () => {
      requirePermission(actor, "qualification.rules.manage");
      const input = parseOrThrow(ProposeRulesSchema, raw);
      checkTexts({ rationale: input.rationale });
      const checked = validateRuleContent(input.content);
      if (!checked.ok) throw refuse(422, checked.codes, "That rule set is not allowed.");
      return this.db.transaction((tx) => {
        const row: RuleRow = {
          id: uuidv7(),
          versionNo: nextRuleVersionNo(tx),
          contentJson: JSON.stringify(input.content),
          rationale: input.rationale,
          status: "proposed",
          proposedBy: actor.userId as string,
          proposedAt: nowOf(actor).toISOString(),
          approvedBy: null,
          approvedAt: null,
        };
        insertRule(tx, row);
        auditChange(
          tx,
          actor,
          "qualification.rules.propose",
          { type: "sql_rule", id: row.id },
          {
            version_no: row.versionNo,
          },
        );
        return dto(row);
      });
    });
  }

  approve(actor: CatalogueActor, id: string): SqlRuleDto {
    return audited(this.db, actor, "qualification.rules.approve.refused", "sql_rule", id, () => {
      requirePermission(actor, "qualification.rules.approve");
      return this.db.transaction((tx) => {
        const row = getRule(tx, id);
        if (!row) throw notFound("unknown_rule", "rule set version");
        if (row.status === "approved") throw refuse(409, ["already_approved"], "Already approved.");
        if (row.proposedBy === actor.userId) {
          throw refuse(
            409,
            ["own_proposal"],
            "A rule change is approved by someone other than the person who proposed it.",
          );
        }
        approveRuleRow(tx, id, actor.userId as string, nowOf(actor).toISOString());
        auditChange(
          tx,
          actor,
          "qualification.rules.approve",
          { type: "sql_rule", id },
          { version_no: row.versionNo },
          { status: "proposed" },
        );
        return dto(getRule(tx, id) as RuleRow);
      });
    });
  }

  /** What the rules say about an offer with or without a qualification; stores nothing. */
  answerForOffer(actor: CatalogueActor, rawQuery: unknown): SqlAnswerDto {
    return audited(
      this.db,
      actor,
      "qualification.sql_answer.refused",
      "engagement_offer",
      null,
      () => {
        requirePermission(actor, "qualification.read");
        const { offerId } = parseOrThrow(AnswerQuerySchema, rawQuery);
        return this.db.transaction((tx) => {
          const offer = offerFacts(tx, offerId);
          if (!offer) throw notFound("unknown_offer", "offer");
          const rule = latestApprovedRule(tx);
          const result = evaluateQualification(
            offerId,
            {},
            { versionNo: rule.versionNo, content: JSON.parse(rule.contentJson) as RuleContent },
          );
          return {
            offerId,
            offerKey: offer.key,
            sqlMet: false,
            never: result.never,
            reason: result.never
              ? (result.neverReason as string)
              : "A qualification for this offer is sales-qualified when every listed condition is met.",
            conditions: result.conditions.map((c) => c.key),
          };
        });
      },
    );
  }
}
