import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  REPORTS,
  REPORT_KEYS,
  shapeReport,
  toCsv,
  type ReportExtra,
  type ReportKey,
} from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import { audited, holds, nowOf, type CatalogueActor } from "../../platform/catalogue.js";
import { statusDecisionsInWindow } from "../hypotheses/index.js";
import {
  auditChange,
  checkFreeText,
  notFound,
  refuse,
  requireHuman,
} from "../opportunities/index.js";
import { approvedSignalsBefore } from "../signals/index.js";
import { echo, icpKeyOf, parseQuery, type Filters } from "./filters.js";
import type { AnalyticsIngest } from "./ingest.js";
import type { KpiService } from "./kpis.js";

// Saved reports (feature 012, FR-031 to FR-033; research R-11): one system report per learning question, run with the
// same filters and rules as the KPIs, and people's own copies with their own filters. A copy is a new row and never
// changes the original; a system row never changes. CSV exports hold the same rows and filters as the screen, and only
// codes, identifiers and counts: no contact address, patient-like data or claim text.

const FiltersSchema = z
  .object({
    from: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    to: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    icp: z.enum(["all", "icp_1", "icp_2"]).optional(),
    offer: z.enum(["all", "offer_1", "offer_5", "offer_6"]).optional(),
  })
  .strict();
export const SaveCopySchema = z
  .object({
    reportKey: z.enum(REPORT_KEYS),
    name: z.string().min(1).max(100),
    filters: FiltersSchema,
  })
  .strict();

export interface SavedReportDto {
  id: string;
  reportKey: string;
  name: string;
  question: string;
  filters: z.infer<typeof FiltersSchema>;
  system: boolean;
  ownerUserId: string | null;
}
type Raw = Record<string, unknown>;
const dto = (r: Raw): SavedReportDto => ({
  id: r["id"] as string,
  reportKey: r["report_key"] as string,
  name: r["name"] as string,
  question: REPORTS[r["report_key"] as ReportKey]?.question ?? "",
  filters: JSON.parse(r["filters_json"] as string) as SavedReportDto["filters"],
  system: r["owner_user_id"] === null,
  ownerUserId: (r["owner_user_id"] as string | null) ?? null,
});

export class ReportService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly kpis: KpiService,
    private readonly ingest: AnalyticsIngest,
  ) {}

  list(actor: CatalogueActor): { items: SavedReportDto[] } {
    return audited(this.db, actor, "analytics.read.refused", "saved_report", null, () => {
      requireHuman(actor, "analytics.read");
      const rows = this.db.raw
        .prepare(
          "SELECT * FROM saved_report WHERE owner_user_id IS NULL OR owner_user_id = ? ORDER BY owner_user_id IS NOT NULL, created_at, rowid",
        )
        .all(actor.userId) as Raw[];
      return { items: rows.map(dto) };
    });
  }

  saveCopy(actor: CatalogueActor, raw: unknown): SavedReportDto {
    return audited(this.db, actor, "analytics.report.refused", "saved_report", null, () => {
      requireHuman(actor, "analytics.read");
      const input = parseOrThrow(SaveCopySchema, raw);
      return this.db.transaction((tx) => {
        checkFreeText(tx, { name: input.name });
        if (input.filters.from && input.filters.to && input.filters.from > input.filters.to) {
          throw refuse(422, ["invalid_period"], "The period starts after it ends.");
        }
        const id = uuidv7();
        tx.prepare(
          "INSERT INTO saved_report (id, report_key, name, owner_user_id, filters_json, created_at) VALUES (?,?,?,?,?,?)",
        ).run(
          id,
          input.reportKey,
          input.name,
          actor.userId as string,
          JSON.stringify(input.filters),
          nowOf(actor).toISOString(),
        );
        auditChange(
          tx,
          actor,
          "analytics.report.save",
          { type: "saved_report", id },
          { report_key: input.reportKey },
        );
        return dto(tx.prepare("SELECT * FROM saved_report WHERE id = ?").get(id) as Raw);
      });
    });
  }

  run(actor: CatalogueActor, id: string, rawQuery: unknown) {
    return audited(this.db, actor, "analytics.read.refused", "saved_report", id, () => {
      requireHuman(actor, "analytics.read");
      const row = this.db.raw.prepare("SELECT * FROM saved_report WHERE id = ?").get(id) as
        Raw | undefined;
      if (!row || (row["owner_user_id"] !== null && row["owner_user_id"] !== actor.userId)) {
        throw notFound("unknown_report", "report");
      }
      const report = dto(row);
      const q = parseQuery(rawQuery, report.filters as Partial<Filters>);
      // A saved copy's filters apply unless the query overrides them; the query's `format` is the export format.
      const filters: Filters = { from: q.from, to: q.to, icp: q.icp, offer: q.offer };
      const def = REPORTS[report.reportKey as ReportKey];
      const at = nowOf(actor);
      const seeValue = holds(actor, "opportunities.value.read");
      const result = this.db.transaction((tx) => {
        const groups = def.groups.length
          ? this.kpis.groupsFor(tx, filters, seeValue, at, def.groups)
          : {};
        const rows = shapeReport(def.key, groups, this.extra(tx, def.key, filters));
        return {
          report,
          filters: echo(filters),
          computedAt: this.ingest.computedAt(),
          columns: [...def.columns],
          rows,
        };
      });
      if (q.format !== "csv") return result;
      return {
        csv: toCsv(
          result.columns,
          result.rows.map((r) => result.columns.map((c) => r[c] ?? null)),
        ),
      };
    });
  }

  /** The data a report needs beyond the KPI figures, from the owning modules' public reads and the ledger. */
  private extra(tx: Tx, key: ReportKey, f: Filters): ReportExtra {
    const fromAt = `${f.from}T00:00:00.000Z`;
    const toAt = `${f.to}T23:59:59.999Z`;
    const icp = icpKeyOf(f);
    const accounts = icp
      ? new Set(
          (
            tx.prepare("SELECT account_id FROM analytics_account WHERE icp_key = ?").all(icp) as {
              account_id: string;
            }[]
          ).map((r) => r.account_id),
        )
      : null;
    const keep = (a: string) => accounts === null || accounts.has(a);
    if (key === "hypotheses_verdicts") {
      const decisions = statusDecisionsInWindow(tx, fromAt, toAt).filter((d) => keep(d.accountId));
      const count = (status: string) =>
        new Set(decisions.filter((d) => d.toStatus === status).map((d) => d.hypothesisId)).size;
      return {
        hypothesisVerdicts: [
          { status: "validated", count: count("validated") },
          { status: "rejected", count: count("rejected") },
        ],
      };
    }
    if (key === "signals_before_held") {
      const offer = f.offer === "all" ? null : `offer-${f.offer.slice(-1)}`;
      const held = tx
        .prepare(
          `SELECT subject_id, account_id, occurred_at FROM analytics_fact WHERE kind = 'workshop_held'
           AND substr(occurred_at,1,10) BETWEEN ? AND ? ${offer ? "AND offer_key = ?" : ""} ORDER BY occurred_at, rowid`,
        )
        .all(f.from, f.to, ...(offer ? [offer] : [])) as {
        subject_id: string;
        account_id: string;
        occurred_at: string;
      }[];
      return {
        signalsBeforeHeld: held
          .filter((h) => keep(h.account_id))
          .map((h) => ({
            workshopId: h.subject_id,
            accountId: h.account_id,
            sessionDate: h.occurred_at.slice(0, 10),
            signals: approvedSignalsBefore(tx, h.account_id, h.occurred_at).length,
          })),
      };
    }
    if (key === "nba_to_sessions") {
      const accepted = tx
        .prepare(
          `SELECT account_id, MIN(occurred_at) at FROM analytics_fact WHERE kind = 'invite_accepted'
           AND substr(occurred_at,1,10) BETWEEN ? AND ? GROUP BY account_id`,
        )
        .all(f.from, f.to) as { account_id: string; at: string }[];
      const mine = accepted.filter((a) => keep(a.account_id));
      const reached = (kind: string) =>
        mine.filter(
          (a) =>
            tx
              .prepare(
                "SELECT 1 FROM analytics_fact WHERE kind = ? AND account_id = ? AND occurred_at >= ? LIMIT 1",
              )
              .get(kind, a.account_id, a.at) !== undefined,
        ).length;
      return {
        nbaToSessions: {
          accepted: mine.length,
          requested: reached("offer_requested"),
          held: reached("workshop_held"),
        },
      };
    }
    return {};
  }
}
