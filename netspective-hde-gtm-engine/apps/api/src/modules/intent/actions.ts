import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  INTENT_RULES_V1,
  NBA_ACTIONS,
  REJECT_REASONS,
  toNbaDecidedPayload,
  type IntentRules,
  type NbaAction,
} from "@gtm/domain";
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
import { writeOutbox } from "../../platform/events/outbox.js";
import { getAccount } from "../accounts/index.js";
import { recordAudit } from "../audit/index.js";

// The current intent, the history, the queue and decisions (feature 011 US1, US2, US4; spec FR-020 to FR-023,
// FR-028, FR-029). Reading needs `intent.read`; deciding needs `intent.decide`, and `intent.approve` to accept an
// action that needs approval. Only a person decides: AI and system actors are refused. Accepting records who will
// take the step, by when; it never sends, books, suppresses or changes a qualification. Every decision is kept,
// unchanged, and published (identifiers and codes only) for feature 012.

const DAY_MS = 86_400_000;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const DecisionBody = z
  .object({
    decision: z.enum(["accept", "reject", "snooze"]),
    reasonCode: z.enum(REJECT_REASONS).optional(),
    notes: z.string().trim().min(3).max(300).optional(),
    ownerUserId: z.string().min(1).max(100).optional(),
    dueOn: date.optional(),
    snoozedUntil: date.optional(),
  })
  .strict();

const ListQuery = z
  .object({
    state: z.enum(["open", "snoozed", "accepted", "rejected", "superseded", "expired"]).optional(),
    action: z.enum(NBA_ACTIONS).optional(),
    urgency: z.enum(["low", "normal", "high"]).optional(),
    confidence: z.enum(["low", "medium", "high"]).optional(),
    ownerRole: z.string().min(1).max(60).optional(),
    dueBefore: date.optional(),
    flagged: z.enum(["true", "false"]).optional(),
    sort: z.enum(["score", "review_at", "created_at"]).optional(),
    accountId: z.string().min(1).max(100).optional(),
  })
  .strict();

interface ActionRow {
  id: string;
  account_id: string;
  assessment_id: string;
  action: NbaAction;
  target_kind: string;
  target_id: string;
  reason: string;
  why_json: string;
  evidence_refs_json: string;
  contradicting_refs_json: string;
  urgency: string;
  confidence: string;
  owner_role: string;
  approval: "none" | "decide" | "approve";
  review_at: string;
  alternatives_json: string;
  allowed_json: string;
  assisted: number;
  model: string | null;
  prompt_version: string | null;
  fallback_reason: string | null;
  state: string;
  snoozed_until: string | null;
  superseded_by: string | null;
  superseded_reason: string | null;
  no_longer_allowed_rule: string | null;
  inputs_changed_at: string | null;
  rules_version: string;
  created_at: string;
  score: number;
  account_name: string | null;
}

interface AssessmentRow {
  id: string;
  account_id: string;
  version_no: number;
  dimensions_json: string;
  confidence: string;
  buying_stage: string;
  score: number;
  rationale: string;
  rules_version: string;
  trigger: string;
  created_at: string;
}

const ACTION_SELECT = `SELECT n.*, a.score, acc.name AS account_name FROM next_best_action n
  JOIN intent_assessment a ON a.id = n.assessment_id JOIN account acc ON acc.id = n.account_id`;

export const assessmentView = (r: AssessmentRow) => ({
  id: r.id,
  accountId: r.account_id,
  versionNo: r.version_no,
  dimensions: JSON.parse(r.dimensions_json) as Record<string, unknown>,
  confidence: r.confidence,
  buyingStage: r.buying_stage,
  score: r.score,
  rationale: r.rationale,
  rulesVersion: r.rules_version,
  trigger: r.trigger,
  createdAt: r.created_at,
});

const summary = (r: ActionRow) => ({
  id: r.id,
  accountId: r.account_id,
  accountName: r.account_name,
  action: r.action,
  target: { kind: r.target_kind, id: r.target_id },
  urgency: r.urgency,
  confidence: r.confidence,
  ownerRole: r.owner_role,
  approval: r.approval,
  reviewAt: r.review_at,
  state: r.state,
  assisted: r.assisted === 1,
  noLongerAllowed: r.no_longer_allowed_rule,
  score: r.score,
});

function detail(tx: Tx, r: ActionRow) {
  const allowed = JSON.parse(r.allowed_json) as {
    removed: { action: string; rule: string; facts: string[] }[];
  };
  const decisions = (
    tx
      .prepare("SELECT * FROM nba_decision WHERE action_id = ? ORDER BY decided_at, rowid")
      .all(r.id) as Record<string, string | null>[]
  ).map((d) => ({
    decision: d["decision"],
    reasonCode: d["reason_code"],
    notes: d["notes"],
    ownerUserId: d["owner_user_id"],
    ownerRole: d["owner_role"],
    dueOn: d["due_on"],
    snoozedUntil: d["snoozed_until"],
    decidedBy: d["decided_by"],
    decidedAt: d["decided_at"],
  }));
  // A later proposal of a rejected action shows the earlier rejection and its reason (FR-026a).
  const earlierRejection = tx
    .prepare(
      `SELECT d.reason_code, d.decided_at FROM nba_decision d JOIN next_best_action n ON n.id = d.action_id
       WHERE n.account_id = ? AND n.action = ? AND d.decision = 'reject' AND n.id <> ?
       ORDER BY d.decided_at DESC LIMIT 1`,
    )
    .get(r.account_id, r.action, r.id) as { reason_code: string; decided_at: string } | undefined;
  return {
    ...summary(r),
    assessmentId: r.assessment_id,
    reason: r.reason,
    why: JSON.parse(r.why_json) as Record<string, string>,
    evidenceRefs: JSON.parse(r.evidence_refs_json) as unknown[],
    contradictingRefs: JSON.parse(r.contradicting_refs_json) as unknown[],
    alternatives: JSON.parse(r.alternatives_json) as unknown[],
    removed: allowed.removed.map((x) => ({ action: x.action, rule: x.rule, facts: x.facts })),
    fallbackReason: r.fallback_reason,
    model: r.model,
    promptVersion: r.prompt_version,
    snoozedUntil: r.snoozed_until,
    supersededBy: r.superseded_by,
    supersededReason: r.superseded_reason,
    inputsChangedAt: r.inputs_changed_at,
    earlierRejection: earlierRejection
      ? { reasonCode: earlierRejection.reason_code, decidedAt: earlierRejection.decided_at }
      : null,
    decisions,
    rulesVersion: r.rules_version,
    createdAt: r.created_at,
  };
}

export type ActionDetail = ReturnType<typeof detail>;

export class IntentActions {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly rules: IntentRules = INTENT_RULES_V1,
  ) {}

  private account(tx: Tx, accountId: string) {
    if (!getAccount(tx, accountId))
      throw new CatalogueRefusal(404, "Account not found", ["account_not_found"]);
  }

  /** The account's current assessment, its open or snoozed action, and the latest decided one. */
  current(actor: CatalogueActor, accountId: string) {
    return audited(this.db, actor, "intent.read", "account", accountId, () => {
      requirePermission(actor, "intent.read");
      return this.currentOf(this.db.raw, accountId);
    });
  }

  currentOf(tx: Tx, accountId: string) {
    this.account(tx, accountId);
    const a = tx
      .prepare(
        "SELECT * FROM intent_assessment WHERE account_id = ? ORDER BY version_no DESC LIMIT 1",
      )
      .get(accountId) as AssessmentRow | undefined;
    const open = tx
      .prepare(`${ACTION_SELECT} WHERE n.account_id = ? AND n.state IN ('open','snoozed')`)
      .get(accountId) as ActionRow | undefined;
    const decided = tx
      .prepare(
        `${ACTION_SELECT} WHERE n.account_id = ? AND n.state IN ('accepted','rejected') ORDER BY n.updated_at DESC, n.rowid DESC LIMIT 1`,
      )
      .get(accountId) as ActionRow | undefined;
    return {
      accountId,
      assessment: a ? assessmentView(a) : null,
      action: open ? detail(tx, open) : null,
      lastDecided: decided ? detail(tx, decided) : null,
    };
  }

  history(actor: CatalogueActor, accountId: string) {
    return audited(this.db, actor, "intent.read", "account", accountId, () => {
      requirePermission(actor, "intent.read");
      const tx = this.db.raw;
      this.account(tx, accountId);
      const assessments = (
        tx
          .prepare("SELECT * FROM intent_assessment WHERE account_id = ? ORDER BY version_no DESC")
          .all(accountId) as unknown as AssessmentRow[]
      ).map(assessmentView);
      const actions = (
        tx
          .prepare(
            `${ACTION_SELECT} WHERE n.account_id = ? ORDER BY n.created_at DESC, n.rowid DESC`,
          )
          .all(accountId) as unknown as ActionRow[]
      ).map((r) => detail(tx, r));
      return { assessments, actions };
    });
  }

  list(actor: CatalogueActor, raw: unknown) {
    return audited(this.db, actor, "intent.read", "next_best_action", null, () => {
      requirePermission(actor, "intent.read");
      const q = parseOrThrow(ListQuery, raw ?? {});
      const where: string[] = [];
      const args: (string | number)[] = [];
      if (q.state) {
        where.push("n.state = ?");
        args.push(q.state);
      } else where.push("n.state IN ('open','snoozed')");
      const eq = (col: string, v: string | undefined) => {
        if (v !== undefined) {
          where.push(`${col} = ?`);
          args.push(v);
        }
      };
      eq("n.action", q.action);
      eq("n.urgency", q.urgency);
      eq("n.confidence", q.confidence);
      eq("n.owner_role", q.ownerRole);
      eq("n.account_id", q.accountId);
      if (q.dueBefore) {
        where.push("n.review_at < ?");
        args.push(`${q.dueBefore}T00:00:00.000Z`);
      }
      if (q.flagged === "true")
        where.push("(n.no_longer_allowed_rule IS NOT NULL OR n.inputs_changed_at IS NOT NULL)");
      const order =
        q.sort === "review_at"
          ? "n.review_at ASC"
          : q.sort === "created_at"
            ? "n.created_at DESC"
            : "a.score DESC, n.review_at ASC";
      const rows = this.db.raw
        .prepare(`${ACTION_SELECT} WHERE ${where.join(" AND ")} ORDER BY ${order}, n.id LIMIT 500`)
        .all(...args) as unknown as ActionRow[];
      return { items: rows.map(summary) };
    });
  }

  get(actor: CatalogueActor, id: string) {
    return audited(this.db, actor, "intent.read", "next_best_action", id, () => {
      requirePermission(actor, "intent.read");
      return detail(this.db.raw, this.row(this.db.raw, id));
    });
  }

  private row(tx: Tx, id: string): ActionRow {
    const r = tx.prepare(`${ACTION_SELECT} WHERE n.id = ?`).get(id) as ActionRow | undefined;
    if (!r) throw new CatalogueRefusal(404, "Action not found", ["action_not_found"]);
    return r;
  }

  /** Accept, reject (with a reason) or snooze (at most 30 days) an open action (FR-020 to FR-023). */
  decide(actor: CatalogueActor, id: string, raw: unknown) {
    return audited(this.db, actor, "nba.decide", "next_best_action", id, () => {
      if (actor.actorType !== "human" || !actor.userId)
        throw new CatalogueRefusal(
          403,
          "Forbidden",
          ["human_required"],
          [],
          "Only a person can decide an action.",
        );
      requirePermission(actor, "intent.decide");
      const body = parseOrThrow(DecisionBody, raw);
      if (body.notes) guardFreeText({ notes: body.notes });
      return this.db.transaction((tx) => {
        const r = this.row(tx, id);
        if (r.state !== "open")
          throw new CatalogueRefusal(
            409,
            "Conflict",
            ["action_not_open"],
            [],
            "Only an open action can be decided.",
          );
        const now = nowOf(actor);
        const at = now.toISOString();
        const today = at.slice(0, 10);
        let decisionRow: Record<string, string | null> = {
          reason_code: null,
          notes: body.notes ?? null,
          owner_user_id: null,
          owner_role: null,
          due_on: null,
          snoozed_until: null,
        };
        if (body.decision === "accept") {
          if (r.approval === "approve" && !actor.permissions.includes("intent.approve"))
            throw new CatalogueRefusal(
              403,
              "Approval required",
              ["approval_required", "intent.approve"],
              [],
              "This action needs a person who can approve it.",
            );
          decisionRow = {
            ...decisionRow,
            owner_user_id: body.ownerUserId ?? actor.userId,
            owner_role: r.owner_role,
            due_on: body.dueOn ?? r.review_at.slice(0, 10),
          };
          tx.prepare(
            "UPDATE next_best_action SET state = 'accepted', updated_at = ? WHERE id = ?",
          ).run(at, id);
        } else if (body.decision === "reject") {
          if (!body.reasonCode)
            throw new CatalogueRefusal(
              400,
              "Reason required",
              ["reason_required"],
              [],
              "Choose a reason to reject.",
            );
          decisionRow = { ...decisionRow, reason_code: body.reasonCode };
          tx.prepare(
            "UPDATE next_best_action SET state = 'rejected', updated_at = ? WHERE id = ?",
          ).run(at, id);
        } else {
          if (!body.snoozedUntil)
            throw new CatalogueRefusal(
              400,
              "Date required",
              ["snooze_date_required"],
              [],
              "Choose a date to snooze until.",
            );
          const max = new Date(now.getTime() + this.rules.snoozeMaxDays * DAY_MS)
            .toISOString()
            .slice(0, 10);
          if (body.snoozedUntil <= today)
            throw new CatalogueRefusal(
              400,
              "Date in the past",
              ["snooze_in_past"],
              [],
              "Choose a later date.",
            );
          if (body.snoozedUntil > max)
            throw new CatalogueRefusal(
              400,
              "Too far",
              ["snooze_too_far"],
              [],
              `Snooze for at most ${this.rules.snoozeMaxDays} days.`,
            );
          decisionRow = { ...decisionRow, snoozed_until: body.snoozedUntil };
          tx.prepare(
            "UPDATE next_best_action SET state = 'snoozed', snoozed_until = ?, updated_at = ? WHERE id = ?",
          ).run(body.snoozedUntil, at, id);
        }
        const decisionId = uuidv7();
        tx.prepare(
          `INSERT INTO nba_decision (id, action_id, decision, reason_code, notes, owner_user_id, owner_role, due_on,
             snoozed_until, decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        ).run(
          decisionId,
          id,
          body.decision,
          decisionRow["reason_code"] ?? null,
          decisionRow["notes"] ?? null,
          decisionRow["owner_user_id"] ?? null,
          decisionRow["owner_role"] ?? null,
          decisionRow["due_on"] ?? null,
          decisionRow["snoozed_until"] ?? null,
          actor.userId,
          at,
        );
        writeOutbox(
          tx,
          {
            type: "nba.decided",
            actor: { id: actor.userId, type: actor.actorType },
            correlation_id: actor.correlationId,
            causation_id: null,
            idempotency_key: `nba.decided:${decisionId}`,
            provenance: { source: "intent" },
            payload: toNbaDecidedPayload({
              action_id: id,
              account_id: r.account_id,
              action: r.action,
              decision: body.decision,
              reason_code:
                (decisionRow["reason_code"] as (typeof REJECT_REASONS)[number] | null) ?? null,
            }),
          },
          () => now,
        );
        recordAudit(
          tx,
          {
            actorId: actor.userId,
            actorType: actor.actorType,
            action: "nba.decide",
            entityType: "next_best_action",
            entityId: id,
            outcome: "success",
            after: {
              decision: body.decision,
              reason_code: decisionRow["reason_code"],
              snoozed_until: decisionRow["snoozed_until"],
              due_on: decisionRow["due_on"],
              notes: body.notes !== undefined,
            },
            correlationId: actor.correlationId,
          },
          () => now,
        );
        return detail(tx, this.row(tx, id));
      });
    });
  }
}
