import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  FUNNELS,
  KPI_GROUPS,
  KPI_DEFINITIONS_VERSION,
  NAMED_CONVERSIONS,
  OPEN_STAGES,
  countDisplay,
  currentTarget,
  hoursBetween,
  median,
  percentOf,
  toCsv,
  type Display,
  type KpiGroupKey,
  type Stage,
  type TargetVersion,
} from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import { audited, holds, nowOf, type CatalogueActor } from "../../platform/catalogue.js";
import { replyResponseTimes } from "../engagement/index.js";
import {
  auditChange,
  checkFreeText,
  currentValueTotals,
  refuse,
  requireHuman,
} from "../opportunities/index.js";
import { aiCostByAccount } from "../providers/index.js";
import { deliveryEffortOf, requestToBookingTimes } from "../workshops/index.js";
import { echo, icpKeyOf, offerKeyOfFilter, parseQuery, type Filters } from "./filters.js";
import type { AnalyticsIngest } from "./ingest.js";

// KPIs, funnels and targets (feature 012, FR-023 to FR-030; research R-09, R-10). Every figure is computed by fixed,
// tested rules from the fact ledger (through the SQL views) or, for the operations KPIs, at query time through the
// owning modules' public reads. Nothing here calls a model. A figure with no data shows "no data"; a conversion with a
// zero denominator shows "not applicable"; a KPI without a target shows "to be provided" (a null target).

export interface TargetDto {
  kpiKey: string;
  versionNo: number;
  value: number;
  status: TargetVersion["status"];
  source: string;
  note: string | null;
  reviewedAt: string;
  earlier: {
    versionNo: number;
    value: number;
    status: string;
    source: string;
    reviewedAt: string;
  }[];
}
export type Unit = "count" | "percent" | "hours" | "days" | "cost_micros" | "minor_units";
export interface FigureDto {
  key: string;
  label: string;
  definition: string;
  value: number | null;
  display: Display;
  unit: Unit;
  target: TargetDto | null;
  recordIds: string[];
}
export interface FunnelStepDto extends FigureDto {
  conversion?: FigureDto;
}
export interface CapacityLike {
  statusIn(tx: Tx, offerId: string, at: Date): { limit: number | null; used: number };
}

export const UpdateTargetSchema = z
  .object({
    value: z.number().finite(),
    status: z.enum(["hypothesis", "measured", "replaced"]),
    source: z.string().min(1).max(100),
    note: z.string().min(1).max(300).nullish(),
  })
  .strict();
const KPI_KEY = /^[a-z0-9_.]{3,80}$/;

type Row = Record<string, unknown>;
const unique = <T>(xs: readonly T[]): T[] => [...new Set(xs)];

export class KpiService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly ingest: AnalyticsIngest,
    private readonly deps: { capacity?: CapacityLike | undefined } = {},
  ) {}

  // ---- targets -------------------------------------------------------------------------------------------------

  private targetVersions(tx: Tx): TargetVersion[] {
    return (tx.prepare("SELECT * FROM kpi_target ORDER BY kpi_key, version_no").all() as Row[]).map(
      (r) => ({
        kpiKey: r["kpi_key"] as string,
        versionNo: r["version_no"] as number,
        value: r["value"] as number,
        status: r["status"] as TargetVersion["status"],
        source: r["source"] as string,
        note: (r["note"] as string | null) ?? null,
        reviewedAt: r["reviewed_at"] as string,
      }),
    );
  }
  private targetDto(key: string, versions: readonly TargetVersion[]): TargetDto | null {
    const t = currentTarget(key, versions);
    if (!t) return null;
    return {
      kpiKey: t.kpiKey,
      versionNo: t.versionNo,
      value: t.value,
      status: t.status,
      source: t.source,
      note: t.note,
      reviewedAt: t.reviewedAt,
      earlier: versions
        .filter((v) => v.kpiKey === key && v.versionNo < t.versionNo)
        .map((v) => ({
          versionNo: v.versionNo,
          value: v.value,
          status: v.status,
          source: v.source,
          reviewedAt: v.reviewedAt,
        })),
    };
  }

  listTargets(actor: CatalogueActor): { items: TargetDto[] } {
    return audited(this.db, actor, "analytics.read.refused", "kpi_target", null, () => {
      requireHuman(actor, "analytics.read");
      const versions = this.targetVersions(this.db.raw);
      return {
        items: unique(versions.map((v) => v.kpiKey)).map((k) => this.targetDto(k, versions)!),
      };
    });
  }

  updateTarget(actor: CatalogueActor, kpiKey: string, raw: unknown): TargetDto {
    return audited(this.db, actor, "analytics.target.refused", "kpi_target", kpiKey, () => {
      requireHuman(actor, "analytics.targets.manage");
      if (!KPI_KEY.test(kpiKey)) throw refuse(422, ["kpi_key_invalid"], "That is not a KPI key.");
      const input = parseOrThrow(UpdateTargetSchema, raw);
      return this.db.transaction((tx) => {
        checkFreeText(tx, { source: input.source, note: input.note });
        const versions = this.targetVersions(tx);
        const next = (currentTarget(kpiKey, versions)?.versionNo ?? 0) + 1;
        const now = nowOf(actor).toISOString();
        tx.prepare(
          `INSERT INTO kpi_target (id, kpi_key, version_no, value, status, source, note, reviewed_at, recorded_by, recorded_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)`,
        ).run(
          uuidv7(),
          kpiKey,
          next,
          input.value,
          input.status,
          input.source,
          input.note ?? null,
          now,
          actor.userId as string,
          now,
        );
        auditChange(
          tx,
          actor,
          "analytics.target.update",
          { type: "kpi_target", id: kpiKey },
          {
            version_no: next,
            status: input.status,
          },
        );
        return this.targetDto(kpiKey, this.targetVersions(tx))!;
      });
    });
  }

  // ---- reads ---------------------------------------------------------------------------------------------------

  refresh(actor: CatalogueActor): { computedAt: string; ingested: number } {
    return audited(this.db, actor, "analytics.refresh.refused", "analytics", null, () => {
      requireHuman(actor, "analytics.read");
      const r = this.ingest.run();
      this.db.transaction((tx) =>
        auditChange(
          tx,
          actor,
          "analytics.refresh",
          { type: "analytics", id: "ledger" },
          { ingested: r.ingested },
        ),
      );
      return { computedAt: r.computedAt, ingested: r.ingested };
    });
  }

  funnels(actor: CatalogueActor, raw: unknown) {
    return audited(this.db, actor, "analytics.read.refused", "analytics", null, () => {
      requireHuman(actor, "analytics.read");
      const q = parseQuery(raw);
      const body = this.db.transaction((tx) => ({
        filters: echo(q),
        computedAt: this.ingest.computedAt(),
        funnels: this.computeFunnels(tx, q),
      }));
      if (q.format !== "csv") return body;
      const rows: (string | number | null)[][] = [];
      for (const [funnel, steps] of Object.entries(body.funnels)) {
        for (const s of steps)
          rows.push(...figureRows(funnel, [s, ...(s.conversion ? [s.conversion] : [])]));
      }
      return { csv: figuresCsv(rows, q) };
    });
  }

  kpis(actor: CatalogueActor, raw: unknown) {
    return audited(this.db, actor, "analytics.read.refused", "analytics", null, () => {
      requireHuman(actor, "analytics.read");
      const q = parseQuery(raw);
      return this.report(actor, q, q.group ? [q.group] : undefined);
    });
  }

  qualification(actor: CatalogueActor, raw: unknown) {
    return audited(this.db, actor, "analytics.read.refused", "analytics", null, () => {
      requireHuman(actor, "analytics.read");
      const q = parseQuery(raw);
      return this.report(actor, q, ["pipeline"]);
    });
  }

  /** The KPI report for the given groups (all by default), as JSON or a CSV file. */
  report(actor: CatalogueActor, q: ReturnType<typeof parseQuery>, only?: readonly KpiGroupKey[]) {
    const at = nowOf(actor);
    const seeValue = holds(actor, "opportunities.value.read");
    const body = this.db.transaction((tx) => ({
      filters: echo(q),
      computedAt: this.ingest.computedAt(),
      groups: this.computeGroups(tx, q, seeValue, at, only),
    }));
    if (q.format !== "csv") return body;
    const rows: (string | number | null)[][] = [];
    for (const [group, figures] of Object.entries(body.groups))
      rows.push(...figureRows(group, figures));
    return { csv: figuresCsv(rows, q) };
  }

  /** The figures of the groups, for the saved reports (same rules, same filters). */
  groupsFor(tx: Tx, f: Filters, seeValue: boolean, at: Date, only?: readonly KpiGroupKey[]) {
    return this.computeGroups(tx, f, seeValue, at, only);
  }

  // ---- computation ---------------------------------------------------------------------------------------------

  private scope(f: Filters, col = "account_id", withOffer = true): { sql: string; args: string[] } {
    const parts: string[] = [];
    const args: string[] = [];
    const icp = icpKeyOf(f);
    if (icp) {
      parts.push(`${col} IN (SELECT account_id FROM analytics_account WHERE icp_key = ?)`);
      args.push(icp);
    }
    const offer = offerKeyOfFilter(f);
    if (offer && withOffer) {
      parts.push(`${col} IN (SELECT account_id FROM analytics_fact WHERE offer_key = ?)`);
      args.push(offer);
    }
    return { sql: parts.length ? ` AND ${parts.join(" AND ")}` : "", args };
  }

  private hasFacts(tx: Tx, f: Filters): boolean {
    const s = this.scope(f, "account_id", false);
    return (
      tx
        .prepare(
          `SELECT 1 FROM analytics_fact WHERE substr(occurred_at,1,10) BETWEEN ? AND ?${s.sql} LIMIT 1`,
        )
        .get(f.from, f.to, ...s.args) !== undefined
    );
  }

  private figure(
    versions: readonly TargetVersion[],
    key: string,
    label: string,
    definition: string,
    m: { value: number | null; display: Display },
    unit: Unit,
    recordIds: string[] = [],
  ): FigureDto {
    return {
      key,
      label,
      definition,
      value: m.value,
      display: m.display,
      unit,
      target: this.targetDto(key, versions),
      recordIds,
    };
  }

  private funnelAccounts(tx: Tx, view: string, f: Filters): Map<string, Set<string>> {
    const icp = icpKeyOf(f);
    const rows = tx
      .prepare(
        `SELECT v.step, v.account_id FROM ${view} v
         WHERE substr(v.first_at,1,10) BETWEEN ? AND ?
         ${icp ? "AND v.account_id IN (SELECT account_id FROM analytics_account WHERE icp_key = ?)" : ""}`,
      )
      .all(f.from, f.to, ...(icp ? [icp] : [])) as { step: string; account_id: string }[];
    const m = new Map<string, Set<string>>();
    for (const r of rows) m.set(r.step, (m.get(r.step) ?? new Set()).add(r.account_id));
    return m;
  }

  private conversion(
    versions: readonly TargetVersion[],
    key: string,
    label: string,
    from: Set<string>,
    to: Set<string>,
    hasFacts: boolean,
  ): FigureDto {
    const reached = [...to].filter((a) => from.has(a));
    const m = hasFacts
      ? percentOf(reached.length, from.size)
      : ({ value: null, display: "no_data" } as const);
    return this.figure(
      versions,
      key,
      label,
      "The share of the previous step's accounts that reached this step.",
      m,
      "percent",
      reached.sort(),
    );
  }

  private computeFunnels(tx: Tx, f: Filters): Record<string, FunnelStepDto[]> {
    const versions = this.targetVersions(tx);
    const has = this.hasFacts(tx, f);
    const offer = offerKeyOfFilter(f);
    const out: Record<string, FunnelStepDto[]> = {};
    for (const def of Object.values(FUNNELS)) {
      if (offer && def.offerKey !== offer) continue;
      const accounts = this.funnelAccounts(tx, `v_funnel_${def.key}`, f);
      const get = (k: string) => accounts.get(k) ?? new Set<string>();
      const steps: FunnelStepDto[] = def.steps.map((s, i) => {
        const here = get(s.key);
        const base = this.figure(
          versions,
          `${def.key}.${s.key}`,
          `${def.label}: ${s.label}`,
          s.definition,
          countDisplay(here.size, has),
          "count",
          [...here].sort(),
        );
        const prev = i > 0 ? def.steps[i - 1]! : null;
        return prev
          ? {
              ...base,
              conversion: this.conversion(
                versions,
                `${def.key}.${prev.key}_to_${s.key}`,
                `${def.label}: ${prev.label} to ${s.label}`,
                get(prev.key),
                here,
                has,
              ),
            }
          : base;
      });
      // The named conversions that carry the source targets and are not between adjacent steps.
      for (const n of NAMED_CONVERSIONS.filter((c) => c.funnel === def.key)) {
        steps.push({ ...this.conversion(versions, n.key, n.label, get(n.from), get(n.to), has) });
      }
      out[def.key] = steps;
    }
    return out;
  }

  private computeGroups(
    tx: Tx,
    f: Filters,
    seeValue: boolean,
    at: Date,
    only?: readonly KpiGroupKey[],
  ): Record<string, FigureDto[]> {
    const versions = this.targetVersions(tx);
    const has = this.hasFacts(tx, f);
    const wanted = (g: KpiGroupKey) => !only || only.includes(g);
    const out: Record<string, FigureDto[]> = {};
    if (wanted("icp_acquisition")) out["icp_acquisition"] = this.acquisition(tx, f, versions, has);
    if (wanted("offer1") || wanted("offer6") || wanted("offer5")) {
      const funnels = this.computeFunnels(tx, f);
      for (const g of ["offer1", "offer6", "offer5"] as const) {
        if (wanted(g) && funnels[g])
          out[g] = funnels[g]!.flatMap((s) => [
            s as FigureDto,
            ...(s.conversion ? [s.conversion] : []),
          ]);
      }
    }
    if (wanted("pipeline")) out["pipeline"] = this.pipeline(tx, f, versions, has, seeValue);
    if (wanted("operations")) out["operations"] = this.operations(tx, f, versions, has, at);
    // Keep the order of the groups as defined.
    return Object.fromEntries(
      KPI_GROUPS.filter((g) => g.key in out).map((g) => [g.key, out[g.key]!]),
    );
  }

  private distinct(tx: Tx, kind: string, f: Filters, extra = ""): string[] {
    const s = this.scope(f);
    return (
      tx
        .prepare(
          `SELECT DISTINCT account_id FROM analytics_fact WHERE kind = ? AND substr(occurred_at,1,10) BETWEEN ? AND ?${extra}${s.sql} ORDER BY account_id`,
        )
        .all(kind, f.from, f.to, ...s.args) as { account_id: string }[]
    ).map((r) => r.account_id);
  }

  private acquisition(tx: Tx, f: Filters, v: readonly TargetVersion[], has: boolean): FigureDto[] {
    const s = this.scope(f);
    const one = (key: string, label: string, definition: string, ids: string[]) =>
      this.figure(v, key, label, definition, countDisplay(ids.length, has), "count", ids);
    const matched = this.distinct(
      tx,
      "icp_fit",
      f,
      " AND json_extract(details_json,'$.status') IN ('strong','possible')",
    );
    const sent = this.distinct(tx, "message_sent", f);
    const replied = this.distinct(tx, "message_replied", f);
    const contacts = (
      tx
        .prepare(
          `SELECT DISTINCT contact_id FROM analytics_fact WHERE kind = 'message_sent' AND contact_id IS NOT NULL
           AND substr(occurred_at,1,10) BETWEEN ? AND ?${s.sql} ORDER BY contact_id`,
        )
        .all(f.from, f.to, ...s.args) as { contact_id: string }[]
    ).map((r) => r.contact_id);
    const repliedOfSent = replied.filter((a) => sent.includes(a));
    return [
      one(
        "acquisition.icp_matched",
        "Accounts matching an ICP",
        "Accounts assessed as a strong or possible fit in the period.",
        matched,
      ),
      one(
        "acquisition.researched",
        "Accounts researched",
        "Accounts with a completed research run in the period.",
        this.distinct(tx, "account_researched", f),
      ),
      one(
        "acquisition.hypotheses_formed",
        "Hypotheses formed",
        "Accounts with a hypothesis recorded in the period.",
        this.distinct(tx, "hypothesis_created", f),
      ),
      one(
        "acquisition.hypotheses_validated",
        "Hypotheses validated",
        "Accounts with a hypothesis validated in the period.",
        this.distinct(tx, "hypothesis_validated", f),
      ),
      this.figure(
        v,
        "acquisition.contacts_reached",
        "Contacts reached",
        "Distinct contacts sent a message in the period.",
        countDisplay(contacts.length, has),
        "count",
        contacts,
      ),
      this.figure(
        v,
        "acquisition.reply_rate",
        "Reply rate",
        "Accounts that replied as a share of the accounts sent a message.",
        has ? percentOf(repliedOfSent.length, sent.length) : { value: null, display: "no_data" },
        "percent",
        repliedOfSent,
      ),
    ];
  }

  /** The current stage of every opportunity at the end of the period, from the ledger. */
  private opportunityStates(tx: Tx, f: Filters) {
    const s = this.scope(f);
    const stage = tx
      .prepare(
        `SELECT subject_id, account_id, occurred_at, json_extract(details_json,'$.to_stage') AS to_stage
         FROM analytics_fact WHERE kind = 'stage_changed' AND substr(occurred_at,1,10) <= ?${s.sql}
         ORDER BY occurred_at, rowid`,
      )
      .all(f.to, ...s.args) as {
      subject_id: string;
      account_id: string;
      occurred_at: string;
      to_stage: Stage;
    }[];
    const outcomes = tx
      .prepare(
        `SELECT json_extract(details_json,'$.opportunity_id') AS opportunity_id, json_extract(details_json,'$.result') AS result, occurred_at
         FROM analytics_fact WHERE kind = 'outcome_recorded' AND substr(occurred_at,1,10) <= ? ORDER BY occurred_at, rowid`,
      )
      .all(f.to) as { opportunity_id: string; result: Stage; occurred_at: string }[];
    const byOpp = new Map<string, { accountId: string; stays: { stage: Stage; at: string }[] }>();
    for (const r of stage) {
      const o = byOpp.get(r.subject_id) ?? { accountId: r.account_id, stays: [] };
      o.stays.push({ stage: r.to_stage, at: r.occurred_at });
      byOpp.set(r.subject_id, o);
    }
    for (const o of outcomes) {
      const e = byOpp.get(o.opportunity_id);
      const last = e?.stays.at(-1);
      if (e && last && last.at <= o.occurred_at && last.stage !== o.result)
        e.stays.push({ stage: o.result, at: o.occurred_at });
    }
    return byOpp;
  }

  private pipeline(
    tx: Tx,
    f: Filters,
    v: readonly TargetVersion[],
    has: boolean,
    seeValue: boolean,
  ): FigureDto[] {
    const figures: FigureDto[] = [];
    const states = this.opportunityStates(tx, f);
    for (const stage of OPEN_STAGES) {
      const ids = [...states.entries()]
        .filter(([, o]) => o.stays.at(-1)?.stage === stage)
        .map(([id]) => id)
        .sort();
      figures.push(
        this.figure(
          v,
          `pipeline.open.${stage}`,
          `Open at ${stage.replace(/_/g, " ")}`,
          "Open opportunities at this stage at the end of the period.",
          countDisplay(ids.length, has),
          "count",
          ids,
        ),
      );
    }
    // Median days in each stage, from the time an opportunity entered it to the time it left it.
    for (const stage of OPEN_STAGES) {
      const days: number[] = [];
      for (const o of states.values()) {
        o.stays.forEach((s, i) => {
          const next = o.stays[i + 1];
          if (s.stage === stage && next)
            days.push(Math.round((hoursBetween(s.at, next.at) / 24) * 10) / 10);
        });
      }
      const m = median(days);
      figures.push(
        this.figure(
          v,
          `pipeline.days_in.${stage}`,
          `Median days at ${stage.replace(/_/g, " ")}`,
          "Median days from entering the stage to leaving it, for stays that ended.",
          m === null ? { value: null, display: "no_data" } : { value: m, display: "value" },
          "days",
        ),
      );
    }
    // Stage-to-stage conversion over opportunities that reached each stage in the period.
    const reached = this.funnelOpps(tx, f);
    for (let i = 1; i < OPEN_STAGES.length; i++) {
      const a = reached.get(OPEN_STAGES[i - 1]!) ?? new Set<string>();
      const b = reached.get(OPEN_STAGES[i]!) ?? new Set<string>();
      figures.push(
        this.conversion(
          v,
          `pipeline.conv.${OPEN_STAGES[i - 1]}_to_${OPEN_STAGES[i]}`,
          `${OPEN_STAGES[i - 1]} to ${OPEN_STAGES[i]}`,
          a,
          b,
          has,
        ),
      );
    }
    // Closed by result and reason (corrections are not counted again).
    const closed = tx
      .prepare(
        `SELECT subject_id, json_extract(details_json,'$.result') AS result, json_extract(details_json,'$.reason_code') AS reason,
           json_extract(details_json,'$.opportunity_id') AS opportunity_id
         FROM analytics_fact WHERE kind = 'outcome_recorded' AND substr(occurred_at,1,10) BETWEEN ? AND ?${this.scope(f).sql} ORDER BY occurred_at, rowid`,
      )
      .all(f.from, f.to, ...this.scope(f).args) as {
      subject_id: string;
      result: string;
      reason: string;
      opportunity_id: string;
    }[];
    figures.push(
      this.figure(
        v,
        "pipeline.closed.total",
        "Closed",
        "Opportunities closed in the period.",
        countDisplay(closed.length, has),
        "count",
        closed.map((c) => c.opportunity_id),
      ),
    );
    for (const result of ["won", "lost", "deferred", "disqualified"]) {
      const rows = closed.filter((c) => c.result === result);
      figures.push(
        this.figure(
          v,
          `pipeline.closed.${result}`,
          `Closed as ${result}`,
          "Opportunities closed with this result in the period.",
          countDisplay(rows.length, has),
          "count",
          rows.map((r) => r.opportunity_id),
        ),
      );
      for (const reason of unique(rows.map((r) => r.reason)).sort()) {
        const withReason = rows.filter((r) => r.reason === reason);
        figures.push(
          this.figure(
            v,
            `pipeline.closed.${result}.${reason}`,
            `${result}: ${reason.replace(/_/g, " ")}`,
            "Opportunities closed with this result and reason in the period.",
            countDisplay(withReason.length, has),
            "count",
            withReason.map((r) => r.opportunity_id),
          ),
        );
      }
    }
    if (seeValue) {
      const icp = icpKeyOf(f);
      const accountIds = icp
        ? (
            tx.prepare("SELECT account_id FROM analytics_account WHERE icp_key = ?").all(icp) as {
              account_id: string;
            }[]
          ).map((r) => r.account_id)
        : undefined;
      for (const t of currentValueTotals(tx, accountIds)) {
        figures.push(
          this.figure(
            v,
            `pipeline.value_sum.${t.currency.toLowerCase()}`,
            `Buyer-confirmed value (${t.currency})`,
            "The sum of the current buyer-confirmed value of each opportunity. Shown only to people who may see commercial values.",
            { value: t.sumMinor, display: "value" },
            "minor_units",
          ),
        );
      }
    }
    return figures;
  }

  /** Opportunities that first reached each stage in the period, from the pipeline view. */
  private funnelOpps(tx: Tx, f: Filters): Map<string, Set<string>> {
    const icp = icpKeyOf(f);
    const rows = tx
      .prepare(
        `SELECT step, opportunity_id FROM v_pipeline_stage WHERE substr(first_at,1,10) BETWEEN ? AND ?
         ${icp ? "AND account_id IN (SELECT account_id FROM analytics_account WHERE icp_key = ?)" : ""}`,
      )
      .all(f.from, f.to, ...(icp ? [icp] : [])) as { step: string; opportunity_id: string }[];
    const m = new Map<string, Set<string>>();
    for (const r of rows) m.set(r.step, (m.get(r.step) ?? new Set()).add(r.opportunity_id));
    return m;
  }

  private operations(
    tx: Tx,
    f: Filters,
    v: readonly TargetVersion[],
    has: boolean,
    at: Date,
  ): FigureDto[] {
    const s = this.scope(f);
    const fromAt = `${f.from}T00:00:00.000Z`;
    const toAt = `${f.to}T23:59:59.999Z`;
    const figures: FigureDto[] = [];
    const none = { value: null, display: "no_data" } as const;
    const icp = icpKeyOf(f);
    const icpAccounts = icp
      ? new Set(
          (
            tx.prepare("SELECT account_id FROM analytics_account WHERE icp_key = ?").all(icp) as {
              account_id: string;
            }[]
          ).map((r) => r.account_id),
        )
      : null;
    const inScope = (accountId: string | null) =>
      icpAccounts === null || (accountId !== null && icpAccounts.has(accountId));

    const held = tx
      .prepare(
        `SELECT DISTINCT subject_id, account_id FROM analytics_fact WHERE kind = 'workshop_held' AND substr(occurred_at,1,10) BETWEEN ? AND ?${s.sql}`,
      )
      .all(f.from, f.to, ...s.args) as { subject_id: string; account_id: string }[];
    figures.push(
      this.figure(
        v,
        "operations.held_sessions",
        "Held sessions",
        "Workshops held in the period.",
        countDisplay(held.length, has),
        "count",
        held.map((h) => h.subject_id).sort(),
      ),
    );

    const efforts = held
      .map((h) => ({ id: h.subject_id, e: deliveryEffortOf(tx, h.subject_id) }))
      .filter((x): x is { id: string; e: NonNullable<typeof x.e> } => x.e !== null);
    const hours = efforts.map((x) => x.e.prepHours + x.e.sessionHours * x.e.people);
    figures.push(
      this.figure(
        v,
        "operations.engineer_hours_per_held",
        "Engineer hours per held session",
        "Preparation hours plus session hours times people, averaged over held sessions with effort recorded.",
        hours.length
          ? {
              value: Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10,
              display: "value",
            }
          : none,
        "hours",
        efforts.map((x) => x.id).sort(),
      ),
    );

    const replyHours = replyResponseTimes(tx, fromAt, toAt)
      .filter((r) => r.respondedAt !== null && inScope(r.accountId))
      .map((r) => hoursBetween(r.receivedAt, r.respondedAt as string));
    const mr = median(replyHours);
    figures.push(
      this.figure(
        v,
        "operations.reply_response_hours",
        "Median reply response time",
        "Median calendar hours from an inbound reply to the first human response.",
        mr === null ? none : { value: mr, display: "value" },
        "hours",
      ),
    );
    const bookHours = requestToBookingTimes(tx, fromAt, toAt)
      .filter((r) => inScope(r.accountId))
      .map((r) => hoursBetween(r.requestedAt, r.bookedAt));
    const mb = median(bookHours);
    figures.push(
      this.figure(
        v,
        "operations.booking_response_hours",
        "Median time from request to booking",
        "Median calendar hours from an offer request to the booking.",
        mb === null ? none : { value: mb, display: "value" },
        "hours",
      ),
    );

    const cost = aiCostByAccount(tx, fromAt, toAt).filter((c) => inScope(c.accountId));
    const totalCost = cost.reduce((a, c) => a + c.costMicros, 0);
    const invocations = cost.reduce((a, c) => a + c.invocations, 0);
    figures.push(
      this.figure(
        v,
        "operations.ai_cost_total",
        "AI and research cost",
        "The cost of model calls in the period, in micro-units.",
        invocations ? { value: totalCost, display: "value" } : none,
        "cost_micros",
      ),
    );
    const researched = this.distinct(tx, "account_researched", f);
    figures.push(
      this.figure(
        v,
        "operations.ai_cost_per_researched",
        "AI and research cost per researched account",
        "Total cost divided by accounts researched in the period.",
        invocations
          ? researched.length
            ? { value: Math.round(totalCost / researched.length), display: "value" }
            : { value: null, display: "not_applicable" }
          : none,
        "cost_micros",
        researched,
      ),
    );
    figures.push(
      this.figure(
        v,
        "operations.ai_cost_per_held",
        "AI and research cost per held session",
        "Total cost divided by sessions held in the period.",
        invocations
          ? held.length
            ? { value: Math.round(totalCost / held.length), display: "value" }
            : { value: null, display: "not_applicable" }
          : none,
        "cost_micros",
        held.map((h) => h.subject_id).sort(),
      ),
    );

    if (this.deps.capacity) {
      for (const offerId of ["offer-1", "offer-6"]) {
        try {
          const c = this.deps.capacity.statusIn(tx, offerId, new Date(toAt));
          figures.push(
            this.figure(
              v,
              `operations.capacity_used.${offerId}`,
              `Capacity used: ${offerId}`,
              "Sessions used as a share of the limit for the month containing the end of the period.",
              c.limit === null
                ? { value: null, display: "not_applicable" }
                : percentOf(c.used, c.limit),
              "percent",
            ),
          );
        } catch {
          // An offer without capacity data simply shows no figure.
        }
      }
    }
    const nba = tx
      .prepare(
        `SELECT json_extract(details_json,'$.decision') AS decision FROM analytics_fact WHERE kind = 'nba_decided' AND substr(occurred_at,1,10) BETWEEN ? AND ?${s.sql}`,
      )
      .all(f.from, f.to, ...s.args) as { decision: string }[];
    figures.push(
      this.figure(
        v,
        "operations.nba_acceptance",
        "Next best action acceptance",
        "Accepted actions as a share of all decided actions.",
        has ? percentOf(nba.filter((n) => n.decision === "accept").length, nba.length) : none,
        "percent",
      ),
    );
    void at;
    return figures;
  }
}

function figureRows(group: string, figures: FigureDto[]): (string | number | null)[][] {
  return figures.map((f) => [
    group,
    f.key,
    f.label,
    f.value,
    f.display,
    f.unit,
    f.target?.value ?? null,
    f.target?.status ?? "to be provided",
    f.target?.reviewedAt ?? null,
  ]);
}
function figuresCsv(rows: (string | number | null)[][], q: Filters): string {
  const header = [
    "group",
    "key",
    "label",
    "value",
    "display",
    "unit",
    "target",
    "targetStatus",
    "targetReviewedAt",
  ];
  return toCsv(header, [
    [
      `# ${KPI_DEFINITIONS_VERSION}`,
      `from ${q.from}`,
      `to ${q.to}`,
      `icp ${q.icp}`,
      `offer ${q.offer}`,
      null,
      null,
      null,
      null,
    ],
    ...rows,
  ]);
}
