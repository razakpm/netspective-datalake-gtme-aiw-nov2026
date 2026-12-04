import { IntentAssessmentSchema } from "@gtm/ai-contracts";
import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  ACTION_LABELS,
  ACTION_SPECS,
  allowedActions,
  buyingStage,
  confidenceBand,
  fallbackAlternatives,
  fallbackChoice,
  INTENT_RULES_V1,
  knownTargets,
  reviewAt,
  secondaryScore,
  supportingRefs,
  targetFor,
  templateRationale,
  templateWhy,
  toIntentAssessedPayload,
  toNbaFlaggedPayload,
  toNbaProposedPayload,
  urgencyOf,
  type AllowedResult,
  type AssessmentTrigger,
  type IntentRules,
  type NbaAction,
  type Ref,
  type RuleId,
  type SupersedeReason,
  type TargetKind,
} from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { writeOutbox } from "../../platform/events/outbox.js";
import { recordAudit } from "../audit/index.js";
import { chooseWithAssistant, type ReasoningActor, type ReasoningDeps } from "./reasoning.js";
import { assessmentOf, type IntentStateBuilder } from "./state-builder.js";

// One evaluation (feature 011, research R-06, R-09; spec FR-007, FR-010 to FR-019, FR-026, FR-026a, FR-027):
// build the state (reads, outside a transaction), compute the band, stage and allowed set (pure rules), let the
// assistant choose within the allowed set or take the fixed fallback, then in ONE transaction write the
// assessment version, keep an unchanged open action or supersede it, and flag accepted actions the change affects.
// The partial unique index keeps one open action per account; a concurrent evaluation that loses retries once.

const SUPERSEDE_BY_RULE: Partial<Record<RuleId, SupersedeReason>> = {
  low_confidence: "confidence",
  icp_unknown: "confidence",
  sql_not_met: "qualification",
  nothing_to_alert: "qualification",
  no_qualification: "qualification",
  already_disqualified: "qualification",
  offer_full: "capacity",
  offer_not_in_force: "capacity",
  offer_not_routed: "capacity",
  target_not_contactable: "suppression",
  no_contact: "suppression",
  nothing_to_suppress: "suppression",
  icp_excluded: "icp",
  icp_offer_mismatch: "icp",
};

export interface EvaluateOptions {
  trigger: AssessmentTrigger;
  actor: ReasoningActor;
  now: Date;
  /** The nightly run returning a snoozed action whose date has passed. */
  snoozeEnded?: boolean;
}

export interface EvaluationResult {
  assessmentId: string;
  actionId: string;
  /** False when the open action was kept unchanged. */
  proposed: boolean;
  supersededId: string | null;
}

interface OpenRow {
  id: string;
  action: NbaAction;
  target_kind: string;
  target_id: string;
  state: "open" | "snoozed";
}

interface Choice {
  action: NbaAction;
  target: { kind: TargetKind; id: string };
  alternatives: { action: NbaAction; reason: string }[];
  why: { this: string; now: string; person: string; wouldChange: string };
  evidenceRefs: Ref[];
  assisted: { invocationId: string; model: string; promptVersion: string } | null;
  fallbackReason: string | null;
}

export class IntentEvaluator {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly builder: IntentStateBuilder,
    private readonly reasoning: Omit<ReasoningDeps, "db">,
    private readonly rules: IntentRules = INTENT_RULES_V1,
  ) {}

  async evaluate(accountId: string, o: EvaluateOptions): Promise<EvaluationResult> {
    const rules = this.rules;
    const built = this.builder.build(accountId, o.now);
    const state = built.state;
    const { band, reasons } = confidenceBand(state, rules);
    const stage = buyingStage(state, rules);
    const result = allowedActions(state, rules, band);
    const rationale = templateRationale({ band, bandReasons: reasons, stage, state });
    const assessmentId = uuidv7();
    const assessment = IntentAssessmentSchema.parse(
      assessmentOf(built, { band, stage, rationale, rulesVersion: rules.version }),
    );

    const choice = await this.choose(
      assessmentId,
      assessment,
      built.evidence,
      result,
      state,
      band,
      stage,
      o,
    );
    const urgency = urgencyOf(choice.action, state, rules);
    const score = secondaryScore({ band, stage, urgency, fit: state.icp.fit }, rules);
    const contradicting = state.contradictions;

    const write = () =>
      this.db.transaction((tx) => {
        const at = o.now.toISOString();
        const prev = tx
          .prepare(
            "SELECT version_no, inputs_hash, confidence FROM intent_assessment WHERE account_id = ? ORDER BY version_no DESC LIMIT 1",
          )
          .get(accountId) as
          { version_no: number; inputs_hash: string; confidence: string } | undefined;
        tx.prepare(
          `INSERT INTO intent_assessment (id, account_id, version_no, dimensions_json, confidence, buying_stage, score,
             rationale, rules_version, inputs_hash, trigger, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        ).run(
          assessmentId,
          accountId,
          (prev?.version_no ?? 0) + 1,
          JSON.stringify(assessment.dimensions),
          band,
          stage,
          score,
          rationale,
          rules.version,
          state.inputsHash,
          o.trigger,
          at,
        );
        this.event(
          tx,
          o,
          "intent.assessed",
          `intent.assessed:${assessmentId}`,
          toIntentAssessedPayload({
            assessment_id: assessmentId,
            account_id: accountId,
            confidence: band,
            buying_stage: stage,
          }),
        );
        this.audit(tx, o, "intent.assess", "intent_assessment", assessmentId, {
          account_id: accountId,
          confidence: band,
          buying_stage: stage,
          trigger: o.trigger,
          rules_version: rules.version,
        });

        const open = tx
          .prepare(
            "SELECT id, action, target_kind, target_id, state FROM next_best_action WHERE account_id = ? AND state IN ('open','snoozed')",
          )
          .get(accountId) as OpenRow | undefined;
        const stillAllowed = open ? result.allowed.includes(open.action) : false;
        const same =
          open !== undefined &&
          open.action === choice.action &&
          open.target_kind === choice.target.kind &&
          open.target_id === choice.target.id;
        // An open action is kept when the choice is unchanged and still allowed; a snoozed one is kept while
        // still allowed until its date passes, and then only if the choice is unchanged (it reopens).
        const keep =
          open !== undefined &&
          stillAllowed &&
          (open.state === "snoozed" && !o.snoozeEnded ? true : same);

        let actionId: string;
        let proposed = false;
        let supersededId: string | null = null;
        if (open && keep) {
          actionId = open.id;
          if (open.state === "snoozed" && o.snoozeEnded) {
            tx.prepare(
              "UPDATE next_best_action SET state = 'open', snoozed_until = NULL, updated_at = ? WHERE id = ?",
            ).run(at, open.id);
          }
          this.audit(tx, o, "nba.recheck", "next_best_action", open.id, {
            assessment_id: assessmentId,
          });
        } else {
          actionId = uuidv7();
          proposed = true;
          if (open) {
            supersededId = open.id;
            const reason: SupersedeReason = !stillAllowed
              ? (SUPERSEDE_BY_RULE[result.removed.find((r) => r.action === open.action)!.rule] ??
                "inputs_changed")
              : o.snoozeEnded && open.state === "snoozed"
                ? "snooze_ended"
                : prev && prev.confidence !== band
                  ? "confidence"
                  : "inputs_changed";
            tx.prepare(
              `UPDATE next_best_action SET state = 'superseded', snoozed_until = NULL, superseded_by = ?,
                 superseded_reason = ?, updated_at = ? WHERE id = ?`,
            ).run(actionId, reason, at, open.id);
            this.audit(tx, o, "nba.supersede", "next_best_action", open.id, {
              superseded_by: actionId,
              reason,
            });
          }
          const spec = ACTION_SPECS[choice.action];
          tx.prepare(
            `INSERT INTO next_best_action (id, account_id, assessment_id, action, target_kind, target_id, reason,
               why_json, evidence_refs_json, contradicting_refs_json, urgency, confidence, owner_role, approval,
               review_at, alternatives_json, allowed_json, assisted, ai_invocation_id, model, prompt_version,
               fallback_reason, state, rules_version, created_at, updated_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'open',?,?,?)`,
          ).run(
            actionId,
            accountId,
            assessmentId,
            choice.action,
            choice.target.kind,
            choice.target.id,
            clip(`${ACTION_LABELS[choice.action]}. ${choice.why.this}`, 600),
            JSON.stringify(choice.why),
            JSON.stringify(choice.evidenceRefs),
            JSON.stringify(contradicting),
            urgency,
            band,
            spec.ownerRole,
            spec.approval,
            reviewAt(urgency, at, rules),
            JSON.stringify(choice.alternatives),
            JSON.stringify(allowedJson(result)),
            choice.assisted ? 1 : 0,
            choice.assisted?.invocationId ?? null,
            choice.assisted?.model ?? null,
            choice.assisted?.promptVersion ?? null,
            choice.fallbackReason,
            rules.version,
            at,
            at,
          );
          this.event(
            tx,
            o,
            "nba.proposed",
            `nba.proposed:${actionId}`,
            toNbaProposedPayload({
              action_id: actionId,
              account_id: accountId,
              action: choice.action,
              assisted: choice.assisted !== null,
              supersedes: supersededId,
            }),
          );
          this.audit(tx, o, "nba.propose", "next_best_action", actionId, {
            account_id: accountId,
            action: choice.action,
            assisted: choice.assisted !== null,
            fallback_reason: choice.fallbackReason,
            supersedes: supersededId,
          });
        }

        // Accepted actions are never changed: they are flagged (FR-026).
        const accepted = tx
          .prepare(
            "SELECT id, action, no_longer_allowed_rule FROM next_best_action WHERE account_id = ? AND state = 'accepted'",
          )
          .all(accountId) as {
          id: string;
          action: NbaAction;
          no_longer_allowed_rule: string | null;
        }[];
        for (const a of accepted) {
          const removal = result.removed.find((r) => r.action === a.action);
          if (removal && a.no_longer_allowed_rule === null) {
            tx.prepare(
              "UPDATE next_best_action SET no_longer_allowed_rule = ?, updated_at = ? WHERE id = ?",
            ).run(removal.rule, at, a.id);
            this.flag(tx, o, a.id, accountId, removal.rule);
          } else if (prev && prev.inputs_hash !== state.inputsHash) {
            tx.prepare(
              "UPDATE next_best_action SET inputs_changed_at = ?, updated_at = ? WHERE id = ?",
            ).run(at, at, a.id);
            this.flag(tx, o, a.id, accountId, "inputs_changed");
          }
        }
        return { assessmentId, actionId, proposed, supersededId };
      });

    try {
      return write();
    } catch (error) {
      // A concurrent evaluation created the open action first: retry once against it.
      if (
        error instanceof Error &&
        /UNIQUE constraint failed: next_best_action\.account_id/.test(error.message)
      ) {
        return write();
      }
      throw error;
    }
  }

  private async choose(
    assessmentId: string,
    assessment: ReturnType<typeof IntentAssessmentSchema.parse>,
    evidence: { kind: Ref["kind"]; id: string; text: string }[],
    result: AllowedResult,
    state: Parameters<typeof targetFor>[1],
    band: AllowedResult["band"],
    stage: ReturnType<typeof buyingStage>,
    o: EvaluateOptions,
  ): Promise<Choice> {
    const ai = await chooseWithAssistant(
      { ...this.reasoning, db: this.db },
      {
        assessment,
        assessmentId,
        allowed: result.allowed,
        removed: result.removed.map((r) => ({ action: r.action, rule: r.rule })),
        targets: knownTargets(state),
        evidence,
      },
      o.actor,
      () => o.now,
    );
    if (ai.ok) {
      return {
        action: ai.output.action as NbaAction,
        target: ai.output.target as Choice["target"],
        alternatives: ai.output.alternatives as Choice["alternatives"],
        why: ai.output.why,
        evidenceRefs: ai.output.evidenceRefs as Ref[],
        assisted: {
          invocationId: ai.invocation.id,
          model: ai.invocation.model,
          promptVersion: ai.invocation.promptVersion,
        },
        fallbackReason: null,
      };
    }
    const action = fallbackChoice(result.allowed, state, this.rules);
    const target = targetFor(action, state);
    return {
      action,
      target,
      alternatives: fallbackAlternatives(action, result.allowed, this.rules).map((a) => ({
        action: a,
        reason: ACTION_LABELS[a],
      })),
      why: templateWhy({ action, target, band, stage, result, state }),
      evidenceRefs: supportingRefs(action, state),
      assisted: null,
      fallbackReason: ai.reason === "off" ? null : ai.reason,
    };
  }

  private flag(tx: Tx, o: EvaluateOptions, actionId: string, accountId: string, rule: string) {
    this.event(
      tx,
      o,
      "nba.flagged",
      `nba.flagged:${actionId}:${rule}:${o.now.toISOString()}`,
      toNbaFlaggedPayload({
        action_id: actionId,
        account_id: accountId,
        rule,
      }),
    );
    this.audit(tx, o, "nba.flag", "next_best_action", actionId, { rule });
  }

  private event(
    tx: Tx,
    o: EvaluateOptions,
    type: string,
    key: string,
    payload: Record<string, unknown>,
  ) {
    writeOutbox(
      tx,
      {
        type,
        actor: { id: o.actor.userId, type: o.actor.actorType },
        correlation_id: o.actor.correlationId,
        causation_id: null,
        idempotency_key: key,
        provenance: { source: "intent" },
        payload,
      },
      () => o.now,
    );
  }

  private audit(
    tx: Tx,
    o: EvaluateOptions,
    action: string,
    entityType: string,
    entityId: string,
    after: Record<string, unknown>,
  ) {
    recordAudit(
      tx,
      {
        actorId: o.actor.userId,
        actorType: o.actor.actorType,
        action,
        entityType,
        entityId,
        outcome: "success",
        after,
        correlationId: o.actor.correlationId,
      },
      () => o.now,
    );
  }
}

const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`;

/** What `allowed_json` stores: the band, the allowed list and every removed action with all its rules. */
export function allowedJson(result: AllowedResult) {
  return {
    rulesVersion: result.rulesVersion,
    band: result.band,
    allowed: result.allowed,
    removed: result.removed.map((r) => ({
      action: r.action,
      rule: r.rule,
      rules: r.rules,
      facts: r.facts,
    })),
  };
}
