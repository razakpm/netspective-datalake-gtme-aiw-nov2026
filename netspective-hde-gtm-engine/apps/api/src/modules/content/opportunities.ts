import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  opportunityFlags,
  opportunityTransition,
  validateOpportunitySources,
  type OpportunitySource,
  type OpportunityStatus,
  type SourceFacts,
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
import { hypothesisForContent } from "../hypotheses/index.js";
import { activeDefinitions } from "../icp/index.js";
import { capacityOf, offerFacts } from "../offers/index.js";
import { signalsByIds } from "../signals/index.js";
import { auditChange, notFound, refuse, staleVersion } from "./actor.js";

// Content opportunities (feature 009 US1, research R-02). An opportunity rests on a validated, current
// hypothesis or a cluster of at least three approved, current signals of one type; the ICP must be active
// and the offer available. Flags are computed on read and never stored. Nothing here sends anything.

const SourceSchema = z
  .object({
    kind: z.enum(["hypothesis", "signal", "evidence"]),
    refId: z.string().min(1).max(100),
    role: z.enum(["supporting", "contradicting"]),
  })
  .strict();
export const CreateOpportunitySchema = z
  .object({
    icpKey: z.string().min(1).max(40),
    personaKey: z.string().min(1).max(60),
    offerId: z.string().min(1).max(100),
    substantivePoint: z.string().trim().min(10).max(500),
    themeKey: z.string().min(1).max(60).optional(),
    sources: z.array(SourceSchema).min(1).max(40),
  })
  .strict();
export const TransitionSchema = z
  .object({
    to: z.enum(["idea", "drafting", "in_review", "approved", "retired"]),
    reason: z.string().trim().min(3).max(300).optional(),
    lockNo: z.number().int().min(1),
  })
  .strict();
const ListQuery = z
  .object({
    status: z.enum(["idea", "drafting", "in_review", "approved", "retired"]).optional(),
    icpKey: z.string().max(40).optional(),
    offerId: z.string().max(100).optional(),
  })
  .strip();

export interface OpportunityRow {
  id: string;
  icp_key: string;
  persona_key: string;
  offer_id: string;
  substantive_point: string;
  theme_key: string | null;
  status: OpportunityStatus;
  lock_no: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface OpportunityView {
  id: string;
  icpKey: string;
  personaKey: string;
  offerId: string;
  substantivePoint: string;
  themeKey: string | null;
  status: OpportunityStatus;
  sources: OpportunitySource[];
  flags: string[];
  history: {
    fromStatus: string | null;
    toStatus: string;
    reason: string | null;
    changedBy: string;
    changedAt: string;
  }[];
  lockNo: number;
  createdBy: string;
  createdAt: string;
}

export const getOpportunityRow = (tx: Tx, id: string): OpportunityRow | undefined =>
  tx.prepare("SELECT * FROM content_opportunity WHERE id = ?").get(id) as
    OpportunityRow | undefined;

export interface OpportunitySettings {
  businessTimeZone: string;
  staleDays?: number;
}

export class OpportunityService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly settings: OpportunitySettings,
  ) {}

  /** The facts the pure rules read: sources, ICP state, offer state and capacity. */
  facts(
    tx: Tx,
    sources: readonly OpportunitySource[],
    icpKey: string,
    offerId: string,
    now: Date,
  ): SourceFacts {
    const hypotheses: SourceFacts["hypotheses"] = {};
    for (const s of sources.filter((x) => x.kind === "hypothesis")) {
      const h = hypothesisForContent(tx, s.refId, now, this.settings.staleDays ?? 90);
      hypotheses[s.refId] = h
        ? { status: h.status, stale: h.stale, acceptance: h.acceptance }
        : undefined;
    }
    const signals: SourceFacts["signals"] = {};
    for (const sig of signalsByIds(
      tx,
      sources.filter((x) => x.kind === "signal").map((x) => x.refId),
      now,
    )) {
      signals[sig.id] = { approved: sig.approved, current: sig.current, typeKey: sig.typeKey };
    }
    const icpActive = activeDefinitions(tx).some((d) => d.icp === icpKey);
    return { hypotheses, signals, icpActive, offer: this.offerState(tx, offerId, now) };
  }

  offerState(tx: Tx, offerId: string, now: Date): SourceFacts["offer"] {
    const offer = offerFacts(tx, offerId);
    if (!offer) return { active: false, capacityAvailable: false, alternativeOfferId: null };
    const active = offer.status === "approved" || offer.status === "available";
    const capacityAvailable =
      capacityOf(tx, offerId, now, this.settings.businessTimeZone).state !== "exhausted";
    let alternativeOfferId: string | null = null;
    if ((!active || !capacityAvailable) && offerId !== "offer-5") {
      const register = offerFacts(tx, "offer-5");
      if (register && (register.status === "approved" || register.status === "available")) {
        alternativeOfferId = register.id;
      }
    }
    return { active, capacityAvailable, alternativeOfferId };
  }

  create(actor: CatalogueActor, raw: unknown): OpportunityView {
    return audited(
      this.db,
      actor,
      "content_opportunity.create",
      "content_opportunity",
      null,
      () => {
        requirePermission(actor, "content.edit");
        const input = parseOrThrow(CreateOpportunitySchema, raw);
        guardFreeText({ substantivePoint: input.substantivePoint });
        const now = nowOf(actor);
        const id = uuidv7();
        this.db.transaction((tx) => {
          if (!offerFacts(tx, input.offerId)) throw notFound("unknown_offer", "offer");
          const decision = validateOpportunitySources(
            input.sources,
            this.facts(tx, input.sources, input.icpKey, input.offerId, now),
          );
          if (!decision.ok) {
            const codes =
              decision.codes.includes("offer_unavailable") ||
              decision.codes.includes("icp_not_active")
                ? decision.codes
                : [
                    "opportunity_source_invalid",
                    ...decision.codes.filter((c) => c !== "opportunity_source_invalid"),
                  ];
            throw new CatalogueRefusal(
              422,
              "Refused",
              codes,
              [],
              decision.alternativeOfferId
                ? `Refused: ${codes.join(", ")}. Alternative: ${decision.alternativeOfferId}.`
                : `Refused: ${codes.join(", ")}`,
            );
          }
          const at = now.toISOString();
          tx.prepare(
            `INSERT INTO content_opportunity (id, icp_key, persona_key, offer_id, substantive_point, theme_key, status,
             lock_no, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?, 'idea', 1, ?,?,?)`,
          ).run(
            id,
            input.icpKey,
            input.personaKey,
            input.offerId,
            input.substantivePoint,
            input.themeKey ?? null,
            actor.userId,
            at,
            at,
          );
          const src = tx.prepare(
            `INSERT OR IGNORE INTO content_opportunity_source (id, opportunity_id, kind, ref_id, role, added_by, added_at)
           VALUES (?,?,?,?,?,?,?)`,
          );
          for (const s of input.sources)
            src.run(uuidv7(), id, s.kind, s.refId, s.role, actor.userId, at);
          tx.prepare(
            `INSERT INTO content_opportunity_history (id, opportunity_id, from_status, to_status, reason, changed_by, changed_at)
           VALUES (?,?,NULL,'idea',NULL,?,?)`,
          ).run(uuidv7(), id, actor.userId, at);
          auditChange(
            tx,
            actor,
            "content_opportunity.create",
            { type: "content_opportunity", id },
            {
              status: "idea",
              offer_id: input.offerId,
              icp_key: input.icpKey,
              sources: input.sources.length,
            },
          );
        });
        return this.view(this.db.raw, id, now);
      },
    );
  }

  transition(actor: CatalogueActor, id: string, raw: unknown): OpportunityView {
    return audited(
      this.db,
      actor,
      "content_opportunity.transition",
      "content_opportunity",
      id,
      () => {
        requirePermission(actor, "content.edit");
        const input = parseOrThrow(TransitionSchema, raw);
        if (input.reason) guardFreeText({ reason: input.reason });
        const now = nowOf(actor);
        this.db.transaction((tx) => {
          const row = getOpportunityRow(tx, id);
          if (!row) throw notFound("unknown_opportunity", "content opportunity");
          if (row.lock_no !== input.lockNo) throw staleVersion();
          const move = opportunityTransition(row.status, input.to, input.reason);
          if (!move.ok)
            throw refuse(
              move.code === "reason_required" ? 422 : 409,
              [move.code],
              `Refused: ${move.code}`,
            );
          const at = now.toISOString();
          tx.prepare(
            "UPDATE content_opportunity SET status = ?, lock_no = lock_no + 1, updated_at = ? WHERE id = ?",
          ).run(input.to, at, id);
          tx.prepare(
            `INSERT INTO content_opportunity_history (id, opportunity_id, from_status, to_status, reason, changed_by, changed_at)
           VALUES (?,?,?,?,?,?,?)`,
          ).run(uuidv7(), id, row.status, input.to, input.reason ?? null, actor.userId, at);
          auditChange(
            tx,
            actor,
            "content_opportunity.transition",
            { type: "content_opportunity", id },
            { status: input.to },
            { status: row.status },
          );
        });
        return this.view(this.db.raw, id, now);
      },
    );
  }

  get(actor: CatalogueActor, id: string): OpportunityView {
    return audited(this.db, actor, "content_opportunity.read", "content_opportunity", id, () => {
      requirePermission(actor, "content.read");
      if (!getOpportunityRow(this.db.raw, id))
        throw notFound("unknown_opportunity", "content opportunity");
      return this.view(this.db.raw, id, nowOf(actor));
    });
  }

  list(actor: CatalogueActor, rawQuery: unknown): OpportunityView[] {
    return audited(this.db, actor, "content_opportunity.list", "content_opportunity", null, () => {
      requirePermission(actor, "content.read");
      const q = parseOrThrow(ListQuery, rawQuery ?? {});
      const rows = this.db.raw
        .prepare(
          `SELECT id FROM content_opportunity WHERE (? IS NULL OR status = ?) AND (? IS NULL OR icp_key = ?)
           AND (? IS NULL OR offer_id = ?) ORDER BY created_at DESC, id DESC LIMIT 200`,
        )
        .all(
          q.status ?? null,
          q.status ?? null,
          q.icpKey ?? null,
          q.icpKey ?? null,
          q.offerId ?? null,
          q.offerId ?? null,
        ) as { id: string }[];
      const now = nowOf(actor);
      return rows.map((r) => this.view(this.db.raw, r.id, now));
    });
  }

  view(tx: Tx, id: string, now: Date): OpportunityView {
    const row = getOpportunityRow(tx, id)!;
    const sources = (
      tx
        .prepare(
          "SELECT kind, ref_id, role FROM content_opportunity_source WHERE opportunity_id = ? ORDER BY rowid",
        )
        .all(id) as {
        kind: OpportunitySource["kind"];
        ref_id: string;
        role: OpportunitySource["role"];
      }[]
    ).map((s) => ({ kind: s.kind, refId: s.ref_id, role: s.role }));
    const history = (
      tx
        .prepare(
          "SELECT from_status, to_status, reason, changed_by, changed_at FROM content_opportunity_history WHERE opportunity_id = ? ORDER BY rowid",
        )
        .all(id) as {
        from_status: string | null;
        to_status: string;
        reason: string | null;
        changed_by: string;
        changed_at: string;
      }[]
    ).map((h) => ({
      fromStatus: h.from_status,
      toStatus: h.to_status,
      reason: h.reason,
      changedBy: h.changed_by,
      changedAt: h.changed_at,
    }));
    const flags =
      row.status === "retired"
        ? []
        : opportunityFlags(sources, this.facts(tx, sources, row.icp_key, row.offer_id, now));
    return {
      id: row.id,
      icpKey: row.icp_key,
      personaKey: row.persona_key,
      offerId: row.offer_id,
      substantivePoint: row.substantive_point,
      themeKey: row.theme_key,
      status: row.status,
      sources,
      flags,
      history,
      lockNo: row.lock_no,
      createdBy: row.created_by,
      createdAt: row.created_at,
    };
  }
}
