import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  ExperimentDesignSchema,
  PASS_BAR_CRITERIA,
  PassBarSchema,
  EXPERIMENT_FALLBACKS,
  EXPERIMENT_DECISIONS,
  canDecide,
  countCriteria,
  derivedExperimentState,
  evaluatePassBar,
  toExperimentDecidedPayload,
  type ExperimentDesign,
  type ExperimentEvaluation,
  type ExperimentState,
  type PassBar,
} from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import { audited, nowOf, type CatalogueActor } from "../../platform/catalogue.js";
import { writeOutbox } from "../../platform/events/outbox.js";
import { getAccount } from "../accounts/index.js";
import { accountOfContact } from "../contacts/index.js";
import {
  checkFreeText,
  notFound,
  refuse,
  requireHuman,
  auditChange,
} from "../opportunities/index.js";
import {
  buildSnapshot,
  contactability,
  type CohortRef,
  type ManualAttemptRow,
  type NotContactableReason,
} from "./experiment-snapshot.js";

// Experiments (feature 012, FR-010 to FR-017, research R-07). An experiment's counts come from the owning records
// through `buildSnapshot` and the pure rules; only a person holding the restricted `experiments.decide` decides, and
// "pass" is refused unless every criterion is met, with no override. Nothing here sends a message, books a session
// or changes any rule, ICP, routing or offer (a recorded fallback is only a suggestion).

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const CriterionInput = z
  .object({
    key: z.enum(PASS_BAR_CRITERIA),
    threshold: z.number().int().min(1).max(1000),
    status: z.enum(["hypothesis", "measured", "replaced"]),
  })
  .strict();

export const CreateSchema = z
  .object({
    key: z.string().regex(/^[a-z0-9-]{3,60}$/),
    name: z.string().min(1).max(100),
    hypothesis: z.string().min(1).max(500),
    design: z.unknown(),
    passBar: z.array(CriterionInput).min(1),
  })
  .strict();
export const StartSchema = z.object({ startedOn: day }).strict();
export const ReviseSchema = z
  .object({
    design: z.unknown().optional(),
    passBar: z.array(CriterionInput).min(1).optional(),
    endsOn: day.optional(),
    reason: z.string().max(300).optional(),
  })
  .strict();
export const CohortSchema = z
  .object({
    add: z
      .array(
        z.object({ accountId: z.string().min(1), contactId: z.string().min(1).nullish() }).strict(),
      )
      .max(100)
      .optional(),
    remove: z
      .array(z.object({ memberId: z.string().min(1), reason: z.string().min(1).max(300) }).strict())
      .max(100)
      .optional(),
  })
  .strict();
export const ObservationSchema = z
  .object({
    kind: z.enum(["note", "contact_attempt"]),
    accountId: z.string().min(1).nullish(),
    contactId: z.string().min(1).nullish(),
    channel: z.enum(["phone", "meeting", "other"]).nullish(),
    text: z.string().max(500),
    observedOn: day,
  })
  .strict();
export const DecisionSchema = z
  .object({
    decision: z.enum(EXPERIMENT_DECISIONS),
    rationale: z.string().min(10).max(1000),
    fallback: z.enum(EXPERIMENT_FALLBACKS).nullish(),
    newEndsOn: day.nullish(),
  })
  .strict();

type Raw = Record<string, unknown>;
interface ExperimentRow {
  id: string;
  key: string;
  name: string;
  hypothesis: string;
  design: ExperimentDesign;
  passBar: PassBar;
  startedOn: string | null;
  endsOn: string | null;
  state: ExperimentState;
  versionNo: number;
}
const row = (r: Raw): ExperimentRow => ({
  id: r["id"] as string,
  key: r["key"] as string,
  name: r["name"] as string,
  hypothesis: r["hypothesis"] as string,
  design: JSON.parse(r["design_json"] as string) as ExperimentDesign,
  passBar: JSON.parse(r["pass_bar_json"] as string) as PassBar,
  startedOn: (r["started_on"] as string | null) ?? null,
  endsOn: (r["ends_on"] as string | null) ?? null,
  state: r["state"] as ExperimentState,
  versionNo: r["version_no"] as number,
});
const getExperiment = (tx: Tx, id: string): ExperimentRow | undefined => {
  const r = tx.prepare("SELECT * FROM experiment WHERE id = ?").get(id) as Raw | undefined;
  return r ? row(r) : undefined;
};
const addDays = (date: string, n: number): string =>
  new Date(Date.parse(`${date}T00:00:00.000Z`) + n * 86_400_000).toISOString().slice(0, 10);

export interface ExperimentDto {
  id: string;
  key: string;
  name: string;
  hypothesis: string;
  design: ExperimentDesign;
  passBar: PassBar["criteria"];
  startedOn: string | null;
  endsOn: string | null;
  state: ExperimentState;
  versionNo: number;
}
export interface CriterionDto {
  key: string;
  threshold: number;
  count: number;
  state: string;
  missing: string[];
  recordIds: string[];
}
export interface EvaluationDto {
  contactAttempts: number;
  contactTarget: { min: number; max: number };
  sessionsBooked: number;
  criteria: CriterionDto[];
  computedAt: string;
}

export class ExperimentService {
  constructor(private readonly db: SqliteDatabase) {}

  private dto(e: ExperimentRow, today: string): ExperimentDto {
    return {
      id: e.id,
      key: e.key,
      name: e.name,
      hypothesis: e.hypothesis,
      design: e.design,
      passBar: e.passBar.criteria,
      startedOn: e.startedOn,
      endsOn: e.endsOn,
      state: derivedExperimentState(e.state, e.endsOn, today),
      versionNo: e.versionNo,
    };
  }
  private today(actor: CatalogueActor): string {
    return nowOf(actor).toISOString().slice(0, 10);
  }

  private cohortRows(tx: Tx, experimentId: string, activeOnly = false) {
    const rows = tx
      .prepare(
        `SELECT * FROM experiment_cohort_member WHERE experiment_id = ? ${activeOnly ? "AND removed_at IS NULL" : ""} ORDER BY added_at, rowid`,
      )
      .all(experimentId) as Raw[];
    return rows.map((r) => ({
      id: r["id"] as string,
      accountId: r["account_id"] as string,
      contactId: (r["contact_id"] as string | null) ?? null,
      removedAt: (r["removed_at"] as string | null) ?? null,
    }));
  }
  private manualAttempts(tx: Tx, experimentId: string): ManualAttemptRow[] {
    return (
      tx
        .prepare(
          "SELECT id, account_id, contact_id, observed_on FROM experiment_observation WHERE experiment_id = ? AND kind = 'contact_attempt' ORDER BY recorded_at, rowid",
        )
        .all(experimentId) as Raw[]
    ).map((r) => ({
      id: r["id"] as string,
      accountId: (r["account_id"] as string | null) ?? null,
      contactId: (r["contact_id"] as string | null) ?? null,
      observedOn: r["observed_on"] as string,
    }));
  }

  /** The evaluation now: counts from the owning records, then the pure pass-bar rules. */
  evaluationIn(
    tx: Tx,
    e: ExperimentRow,
    at: Date,
  ): { evaluation: ExperimentEvaluation; dto: EvaluationDto } {
    const cohort: CohortRef[] = this.cohortRows(tx, e.id, true).map((m) => ({
      accountId: m.accountId,
      contactId: m.contactId,
    }));
    const counts = countCriteria(
      buildSnapshot(tx, {
        startedOn: e.startedOn,
        endsOn: e.endsOn,
        cohort,
        manualAttempts: this.manualAttempts(tx, e.id),
      }),
    );
    const evaluation = evaluatePassBar(counts, e.passBar);
    return {
      evaluation,
      dto: {
        contactAttempts: counts.contactAttempts.count,
        contactTarget: { min: e.design.contactTarget.min, max: e.design.contactTarget.max },
        sessionsBooked: counts.sessionsBooked.count,
        criteria: evaluation.criteria.map((c) => ({
          key: c.key,
          threshold: c.threshold,
          count: c.count,
          state: c.state,
          missing: c.missingIds,
          recordIds: c.recordIds,
        })),
        computedAt: at.toISOString(),
      },
    };
  }

  list(actor: CatalogueActor): { items: ExperimentDto[] } {
    return audited(this.db, actor, "experiment.read.refused", "experiment", null, () => {
      requireHuman(actor, "experiments.read");
      const today = this.today(actor);
      return {
        items: (
          this.db.raw.prepare("SELECT * FROM experiment ORDER BY created_at, rowid").all() as Raw[]
        ).map((r) => this.dto(row(r), today)),
      };
    });
  }

  get(actor: CatalogueActor, id: string) {
    return audited(this.db, actor, "experiment.read.refused", "experiment", id, () => {
      requireHuman(actor, "experiments.read");
      return this.db.transaction((tx) => {
        const e = getExperiment(tx, id);
        if (!e) throw notFound("unknown_experiment", "experiment");
        const at = nowOf(actor);
        return {
          ...this.dto(e, this.today(actor)),
          cohort: this.cohortDto(tx, id),
          observations: (
            tx
              .prepare(
                "SELECT * FROM experiment_observation WHERE experiment_id = ? ORDER BY recorded_at, rowid",
              )
              .all(id) as Raw[]
          ).map(observationDto),
          revisions: (
            tx
              .prepare(
                "SELECT * FROM experiment_revision WHERE experiment_id = ? ORDER BY version_no",
              )
              .all(id) as Raw[]
          ).map((r) => ({
            versionNo: r["version_no"] as number,
            reason: r["reason"] as string,
            before: JSON.parse(r["before_json"] as string) as unknown,
            after: JSON.parse(r["after_json"] as string) as unknown,
            revisedBy: r["revised_by"] as string,
            revisedAt: r["revised_at"] as string,
          })),
          decisions: (
            tx
              .prepare(
                "SELECT * FROM experiment_decision WHERE experiment_id = ? ORDER BY decided_at, rowid",
              )
              .all(id) as Raw[]
          ).map(decisionDto),
          evaluation: this.evaluationIn(tx, e, at).dto,
        };
      });
    });
  }

  private cohortDto(tx: Tx, experimentId: string) {
    return this.cohortRows(tx, experimentId).map((m) => {
      const c = contactability(tx, m.accountId, m.contactId);
      return {
        id: m.id,
        accountId: m.accountId,
        contactId: m.contactId,
        contactable: c.contactable,
        notContactableReason: c.reason as NotContactableReason | null,
        removedAt: m.removedAt,
      };
    });
  }

  create(actor: CatalogueActor, raw: unknown): ExperimentDto {
    return audited(this.db, actor, "experiment.create.refused", "experiment", null, () => {
      requireHuman(actor, "experiments.manage");
      const input = parseOrThrow(CreateSchema, raw);
      const design = ExperimentDesignSchema.safeParse(input.design);
      const passBar = PassBarSchema.safeParse({ criteria: input.passBar });
      if (!design.success) throw refuse(422, ["design_invalid"], "The design is not valid.");
      if (!passBar.success) throw refuse(422, ["pass_bar_invalid"], "The pass bar is not valid.");
      return this.db.transaction((tx) => {
        checkFreeText(tx, { name: input.name, hypothesis: input.hypothesis });
        if (tx.prepare("SELECT 1 FROM experiment WHERE key = ?").get(input.key)) {
          throw refuse(409, ["experiment_key_exists"], "An experiment with that key exists.");
        }
        const id = uuidv7();
        const now = nowOf(actor).toISOString();
        tx.prepare(
          `INSERT INTO experiment (id, key, name, hypothesis, design_json, pass_bar_json, started_on, ends_on, state,
             version_no, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,NULL,NULL,'draft',1,?,?,?)`,
        ).run(
          id,
          input.key,
          input.name,
          input.hypothesis,
          JSON.stringify(design.data),
          JSON.stringify(passBar.data),
          actor.userId as string,
          now,
          now,
        );
        auditChange(tx, actor, "experiment.create", { type: "experiment", id }, { key: input.key });
        return this.dto(getExperiment(tx, id)!, this.today(actor));
      });
    });
  }

  start(actor: CatalogueActor, id: string, raw: unknown): ExperimentDto {
    return audited(this.db, actor, "experiment.start.refused", "experiment", id, () => {
      requireHuman(actor, "experiments.manage");
      const input = parseOrThrow(StartSchema, raw);
      return this.db.transaction((tx) => {
        const e = getExperiment(tx, id);
        if (!e) throw notFound("unknown_experiment", "experiment");
        if (e.state !== "draft")
          throw refuse(409, ["not_draft"], "Only a draft experiment can be started.");
        const endsOn = addDays(input.startedOn, e.design.windowDays);
        tx.prepare(
          "UPDATE experiment SET started_on = ?, ends_on = ?, state = 'running', updated_at = ? WHERE id = ?",
        ).run(input.startedOn, endsOn, nowOf(actor).toISOString(), id);
        auditChange(
          tx,
          actor,
          "experiment.start",
          { type: "experiment", id },
          { started_on: input.startedOn, ends_on: endsOn },
        );
        return this.dto(getExperiment(tx, id)!, this.today(actor));
      });
    });
  }

  revise(actor: CatalogueActor, id: string, raw: unknown): ExperimentDto {
    return audited(this.db, actor, "experiment.revise.refused", "experiment", id, () => {
      requireHuman(actor, "experiments.manage");
      const input = parseOrThrow(ReviseSchema, raw);
      if (input.design === undefined && input.passBar === undefined && input.endsOn === undefined) {
        throw refuse(422, ["nothing_to_revise"], "Give a design, a pass bar or an end date.");
      }
      const design =
        input.design === undefined ? null : ExperimentDesignSchema.safeParse(input.design);
      const passBar =
        input.passBar === undefined ? null : PassBarSchema.safeParse({ criteria: input.passBar });
      if (design && !design.success)
        throw refuse(422, ["design_invalid"], "The design is not valid.");
      if (passBar && !passBar.success)
        throw refuse(422, ["pass_bar_invalid"], "The pass bar is not valid.");
      return this.db.transaction((tx) => {
        const e = getExperiment(tx, id);
        if (!e) throw notFound("unknown_experiment", "experiment");
        if (e.state === "decided")
          throw refuse(409, ["experiment_decided"], "A decided experiment cannot change.");
        if (input.endsOn !== undefined && e.startedOn !== null && input.endsOn < e.startedOn) {
          throw refuse(422, ["end_before_start"], "The end date is before the start date.");
        }
        const next = {
          design: design?.success ? design.data : e.design,
          passBar: passBar?.success ? passBar.data : e.passBar,
          endsOn: input.endsOn ?? e.endsOn,
        };
        const now = nowOf(actor).toISOString();
        if (e.state === "draft") {
          // Before the experiment starts nothing is kept as a revision: it is still being drafted.
          checkFreeText(tx, { reason: input.reason });
          tx.prepare(
            "UPDATE experiment SET design_json = ?, pass_bar_json = ?, ends_on = ?, updated_at = ? WHERE id = ?",
          ).run(JSON.stringify(next.design), JSON.stringify(next.passBar), next.endsOn, now, id);
        } else {
          if (!input.reason || input.reason.length < 10) {
            throw refuse(
              422,
              ["reason_required_after_contact"],
              "After the contact phase starts, a change needs a reason of at least 10 characters.",
            );
          }
          checkFreeText(tx, { reason: input.reason });
          this.reviseIn(tx, actor, e, next, input.reason);
        }
        auditChange(
          tx,
          actor,
          "experiment.revise",
          { type: "experiment", id },
          { version_no: e.state === "draft" ? e.versionNo : e.versionNo + 1 },
        );
        return this.dto(getExperiment(tx, id)!, this.today(actor));
      });
    });
  }

  /** Keep the earlier version as a revision (same transaction), then apply the change with the next version. */
  private reviseIn(
    tx: Tx,
    actor: CatalogueActor,
    e: ExperimentRow,
    next: { design: ExperimentDesign; passBar: PassBar; endsOn: string | null },
    reason: string,
  ): void {
    const now = nowOf(actor).toISOString();
    const version = e.versionNo + 1;
    tx.prepare(
      `INSERT INTO experiment_revision (id, experiment_id, version_no, before_json, after_json, reason, revised_by, revised_at)
       VALUES (?,?,?,?,?,?,?,?)`,
    ).run(
      uuidv7(),
      e.id,
      version,
      JSON.stringify({ design: e.design, passBar: e.passBar, endsOn: e.endsOn }),
      JSON.stringify(next),
      reason,
      actor.userId as string,
      now,
    );
    tx.prepare(
      "UPDATE experiment SET design_json = ?, pass_bar_json = ?, ends_on = ?, version_no = ?, updated_at = ? WHERE id = ?",
    ).run(
      JSON.stringify(next.design),
      JSON.stringify(next.passBar),
      next.endsOn,
      version,
      now,
      e.id,
    );
  }

  changeCohort(actor: CatalogueActor, id: string, raw: unknown) {
    return audited(this.db, actor, "experiment.cohort.refused", "experiment", id, () => {
      requireHuman(actor, "experiments.manage");
      const input = parseOrThrow(CohortSchema, raw);
      return this.db.transaction((tx) => {
        const e = getExperiment(tx, id);
        if (!e) throw notFound("unknown_experiment", "experiment");
        if (e.state === "decided")
          throw refuse(409, ["experiment_decided"], "A decided experiment cannot change.");
        checkFreeText(
          tx,
          Object.fromEntries((input.remove ?? []).map((r, i) => [`reason${i}`, r.reason])),
        );
        const now = nowOf(actor).toISOString();
        for (const m of input.add ?? []) {
          if (!getAccount(tx, m.accountId))
            throw refuse(422, ["unknown_account"], "An account could not be found.");
          if (m.contactId && accountOfContact(tx, m.contactId) !== m.accountId) {
            throw refuse(
              422,
              ["contact_not_in_account"],
              "A contact does not belong to the account.",
            );
          }
          tx.prepare(
            `INSERT OR IGNORE INTO experiment_cohort_member (id, experiment_id, account_id, contact_id, added_by, added_at)
             VALUES (?,?,?,?,?,?)`,
          ).run(uuidv7(), id, m.accountId, m.contactId ?? null, actor.userId as string, now);
        }
        for (const r of input.remove ?? []) {
          const res = tx
            .prepare(
              "UPDATE experiment_cohort_member SET removed_at = ?, removed_reason = ? WHERE id = ? AND experiment_id = ? AND removed_at IS NULL",
            )
            .run(now, r.reason, r.memberId, id);
          if (Number(res.changes) === 0)
            throw refuse(422, ["unknown_member"], "A cohort member could not be found.");
        }
        auditChange(
          tx,
          actor,
          "experiment.cohort.change",
          { type: "experiment", id },
          {
            added: (input.add ?? []).length,
            removed: (input.remove ?? []).length,
          },
        );
        return this.cohortDto(tx, id);
      });
    });
  }

  recordObservation(actor: CatalogueActor, id: string, raw: unknown) {
    return audited(this.db, actor, "experiment.observation.refused", "experiment", id, () => {
      requireHuman(actor, "experiments.manage");
      const input = parseOrThrow(ObservationSchema, raw);
      return this.db.transaction((tx) => {
        const e = getExperiment(tx, id);
        if (!e) throw notFound("unknown_experiment", "experiment");
        if (e.state === "decided")
          throw refuse(409, ["experiment_decided"], "A decided experiment cannot change.");
        if (input.text.length < 1) throw refuse(422, ["text_required"], "Text is required.");
        checkFreeText(tx, { text: input.text });
        const obsId = uuidv7();
        const now = nowOf(actor).toISOString();
        tx.prepare(
          `INSERT INTO experiment_observation (id, experiment_id, kind, account_id, contact_id, channel, text, observed_on,
             recorded_by, recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        ).run(
          obsId,
          id,
          input.kind,
          input.accountId ?? null,
          input.contactId ?? null,
          input.channel ?? null,
          input.text,
          input.observedOn,
          actor.userId as string,
          now,
        );
        auditChange(
          tx,
          actor,
          "experiment.observation.record",
          { type: "experiment", id },
          { kind: input.kind },
        );
        return observationDto(
          tx.prepare("SELECT * FROM experiment_observation WHERE id = ?").get(obsId) as Raw,
        );
      });
    });
  }

  decide(actor: CatalogueActor, id: string, raw: unknown) {
    return audited(this.db, actor, "experiment.decide.refused", "experiment", id, () => {
      requireHuman(actor, "experiments.decide");
      const input = parseOrThrow(DecisionSchema, raw);
      return this.db.transaction((tx) => {
        const e = getExperiment(tx, id);
        if (!e) throw notFound("unknown_experiment", "experiment");
        const at = nowOf(actor);
        const state = derivedExperimentState(e.state, e.endsOn, at.toISOString().slice(0, 10));
        if (state !== "running" && state !== "awaiting_decision") {
          throw refuse(409, ["not_decidable"], "Only a running experiment can be decided.");
        }
        const { evaluation, dto } = this.evaluationIn(tx, e, at);
        const verdict = canDecide(
          {
            decision: input.decision,
            fallback: input.fallback ?? null,
            newEndsOn: input.newEndsOn ?? null,
          },
          evaluation,
          { type: actor.actorType },
        );
        if (!verdict.ok) {
          throw refuse(
            verdict.code === "human_required" ? 403 : 422,
            [verdict.code],
            "That decision is not allowed.",
          );
        }
        checkFreeText(tx, { rationale: input.rationale });
        const decisionId = uuidv7();
        const now = at.toISOString();
        tx.prepare(
          `INSERT INTO experiment_decision (id, experiment_id, decision, rationale, fallback, counts_json, new_ends_on,
             decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?,?)`,
        ).run(
          decisionId,
          id,
          input.decision,
          input.rationale,
          input.fallback ?? null,
          JSON.stringify(dto),
          input.newEndsOn ?? null,
          actor.userId as string,
          now,
        );
        if (input.decision === "extend") {
          this.reviseIn(
            tx,
            actor,
            e,
            { design: e.design, passBar: e.passBar, endsOn: input.newEndsOn as string },
            `Extended by decision: ${input.rationale}`.slice(0, 300),
          );
          tx.prepare("UPDATE experiment SET state = 'running' WHERE id = ?").run(id);
        } else {
          tx.prepare("UPDATE experiment SET state = 'decided', updated_at = ? WHERE id = ?").run(
            now,
            id,
          );
        }
        writeOutbox(
          tx,
          {
            type: "experiment.decided",
            actor: { id: actor.userId, type: actor.actorType },
            correlation_id: actor.correlationId,
            causation_id: null,
            idempotency_key: null,
            provenance: { source: "analytics" },
            payload: toExperimentDecidedPayload({
              experiment_id: id,
              decision: input.decision,
              fallback: input.fallback ?? null,
            }),
          },
          actor.now,
        );
        auditChange(
          tx,
          actor,
          "experiment.decide",
          { type: "experiment", id },
          {
            decision: input.decision,
            fallback: input.fallback ?? null,
          },
        );
        return decisionDto(
          tx.prepare("SELECT * FROM experiment_decision WHERE id = ?").get(decisionId) as Raw,
        );
      });
    });
  }
}

const observationDto = (r: Raw) => ({
  id: r["id"] as string,
  kind: r["kind"] as string,
  accountId: (r["account_id"] as string | null) ?? null,
  contactId: (r["contact_id"] as string | null) ?? null,
  channel: (r["channel"] as string | null) ?? null,
  text: r["text"] as string,
  observedOn: r["observed_on"] as string,
  recordedBy: r["recorded_by"] as string,
  recordedAt: r["recorded_at"] as string,
});
const decisionDto = (r: Raw) => ({
  id: r["id"] as string,
  decision: r["decision"] as string,
  rationale: r["rationale"] as string,
  fallback: (r["fallback"] as string | null) ?? null,
  counts: JSON.parse(r["counts_json"] as string) as EvaluationDto,
  newEndsOn: (r["new_ends_on"] as string | null) ?? null,
  decidedBy: r["decided_by"] as string,
  decidedAt: r["decided_at"] as string,
});
