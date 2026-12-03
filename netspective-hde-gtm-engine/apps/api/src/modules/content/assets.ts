import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  checkContent,
  PartsSchema,
  statementsOf,
  textHash,
  type ContentCheckResult,
  type Finding,
  type Parts,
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
import { claimUsable, getClaim } from "../claims/index.js";
import { normaliseForCompare } from "@gtm/domain";
import { auditChange, notFound, refuse, staleVersion } from "./actor.js";
import { checkContext } from "./check-context.js";
import { emitContentApproved } from "./events.js";
import { getOpportunityRow, type OpportunityService } from "./opportunities.js";

// Content assets and their versions (feature 009 US2, research R-03, R-04). Each save is an append-only
// version of three parts of statements with its claim links, in one transaction. The checks run on every
// save and again on every read against the claims as they are now. A version is approved only by a person
// holding content.approve who is not its author, and only with no blocking finding.

export const SaveVersionSchema = z
  .object({
    title: z.string().trim().min(3).max(120).optional(),
    parts: PartsSchema,
    changeReason: z.string().trim().min(3).max(300).optional(),
    lockNo: z.number().int().min(1).optional(),
  })
  .strict();
export const ReviewSchema = z
  .object({
    decision: z.enum(["approved", "rejected"]),
    reason: z.string().trim().min(3).max(300).optional(),
  })
  .strict();
export const CheckSchema = z
  .object({ parts: PartsSchema, offerId: z.string().min(1).max(100).optional() })
  .strict();

interface AssetRow {
  id: string;
  opportunity_id: string;
  title: string;
  current_version_no: number;
  lock_no: number;
  created_by: string;
  created_at: string;
}
interface VersionRow {
  id: string;
  asset_id: string;
  version_no: number;
  core_json: string;
  persona_json: string;
  account_json: string;
  text_hash: string;
  source: "human" | "assistant";
  model: string | null;
  prompt_version: string | null;
  change_reason: string | null;
  created_by: string;
  created_at: string;
}

export type ReviewStatus = "needs_review" | "approved" | "rejected" | "approval_lapsed";

export interface VersionView {
  id: string;
  versionNo: number;
  parts: Parts;
  textHash: string;
  source: "human" | "assistant";
  model: string | null;
  promptVersion: string | null;
  changeReason: string | null;
  findings: Finding[];
  reviewStatus: ReviewStatus;
  reliesOnClaims: { claimId: string; usable: boolean }[];
  createdBy: string;
  createdAt: string;
}
export interface AssetView {
  id: string;
  opportunityId: string;
  title: string;
  currentVersionNo: number;
  versions: VersionView[];
  lockNo: number;
  /** What the assistant's verifier dropped from a draft (only on a draft response). */
  assistant?: { dropped: number; codes: string[] } | undefined;
}

export interface NewVersion {
  parts: Parts;
  source: "human" | "assistant";
  changeReason: string | null;
  ai?: { invocationId: string; model: string; promptVersion: string; schemaVersion: string };
}

const partsOf = (v: VersionRow): Parts => ({
  core: JSON.parse(v.core_json) as Parts["core"],
  persona: JSON.parse(v.persona_json) as Parts["persona"],
  account: JSON.parse(v.account_json) as Parts["account"],
});

export const getAssetRow = (tx: Tx, id: string): AssetRow | undefined =>
  tx.prepare("SELECT * FROM content_asset WHERE id = ?").get(id) as AssetRow | undefined;
const getVersionRow = (tx: Tx, id: string): VersionRow | undefined =>
  tx.prepare("SELECT * FROM content_asset_version WHERE id = ?").get(id) as VersionRow | undefined;
const versionByNo = (tx: Tx, assetId: string, versionNo: number): VersionRow | undefined =>
  tx
    .prepare("SELECT * FROM content_asset_version WHERE asset_id = ? AND version_no = ?")
    .get(assetId, versionNo) as VersionRow | undefined;

export class AssetService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly opportunities: OpportunityService,
  ) {}

  /** Refuse patient-like text before anything is stored, and a fact that is not a claim word for word. */
  private validate(tx: Tx, parts: Parts): void {
    guardFreeText({ statements: statementsOf(parts).map((s) => s.statement.text) });
    for (const { statement } of statementsOf(parts)) {
      if (statement.kind !== "fact") continue;
      const claim = statement.claimId ? getClaim(tx, statement.claimId) : null;
      if (!claim || normaliseForCompare(claim.text) !== normaliseForCompare(statement.text)) {
        throw new CatalogueRefusal(
          422,
          "Refused",
          ["fact_unsupported"],
          [],
          "A fact must be chosen from the approved claims, word for word.",
        );
      }
    }
  }

  /** Write one version and its claim links. The caller holds the transaction. */
  insertVersion(
    tx: Tx,
    actor: CatalogueActor,
    assetId: string,
    versionNo: number,
    v: NewVersion,
  ): string {
    const id = uuidv7();
    const at = nowOf(actor).toISOString();
    tx.prepare(
      `INSERT INTO content_asset_version (id, asset_id, version_no, core_json, persona_json, account_json, text_hash,
         source, ai_invocation_id, model, prompt_version, schema_version, change_reason, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      id,
      assetId,
      versionNo,
      JSON.stringify(v.parts.core),
      JSON.stringify(v.parts.persona),
      JSON.stringify(v.parts.account),
      textHash(v.parts),
      v.source,
      v.ai?.invocationId ?? null,
      v.ai?.model ?? null,
      v.ai?.promptVersion ?? null,
      v.ai?.schemaVersion ?? null,
      v.changeReason,
      actor.userId,
      at,
    );
    const link = tx.prepare(
      "INSERT INTO content_claim_link (version_id, statement_ref, claim_id, claim_version_no) VALUES (?,?,?,?)",
    );
    for (const { statement } of statementsOf(v.parts)) {
      if (!statement.claimId) continue;
      const claim = getClaim(tx, statement.claimId);
      if (claim) link.run(id, statement.id, claim.id, statement.claimVersionNo ?? claim.versionNo);
    }
    return id;
  }

  /** Create an asset with its first version (hand-written or drafted). The caller holds the transaction. */
  createIn(
    tx: Tx,
    actor: CatalogueActor,
    opportunityId: string,
    title: string | undefined,
    v: NewVersion,
  ): string {
    const opp = getOpportunityRow(tx, opportunityId);
    if (!opp) throw notFound("unknown_opportunity", "content opportunity");
    if (opp.status === "retired")
      throw refuse(409, ["opportunity_retired"], "The opportunity is retired.");
    this.validate(tx, v.parts);
    const id = uuidv7();
    const at = nowOf(actor).toISOString();
    tx.prepare(
      `INSERT INTO content_asset (id, opportunity_id, title, current_version_no, lock_no, created_by, created_at, updated_at)
       VALUES (?,?,?,1,1,?,?,?)`,
    ).run(id, opportunityId, title ?? opp.substantive_point.slice(0, 120), actor.userId, at, at);
    this.insertVersion(tx, actor, id, 1, { ...v, changeReason: v.changeReason });
    auditChange(
      tx,
      actor,
      "content_asset.create",
      { type: "content_asset", id },
      {
        opportunity_id: opportunityId,
        version_no: 1,
        source: v.source,
      },
    );
    return id;
  }

  /** Save the next version on an asset. The caller holds the transaction. */
  saveIn(
    tx: Tx,
    actor: CatalogueActor,
    assetId: string,
    lockNo: number | undefined,
    v: NewVersion,
    title?: string,
  ): void {
    const asset = getAssetRow(tx, assetId);
    if (!asset) throw notFound("unknown_asset", "content asset");
    if (lockNo !== undefined && asset.lock_no !== lockNo) throw staleVersion();
    if (!v.changeReason)
      throw refuse(422, ["change_reason_required"], "Say why this version changed.");
    this.validate(tx, v.parts);
    const next = asset.current_version_no + 1;
    this.insertVersion(tx, actor, assetId, next, v);
    tx.prepare(
      "UPDATE content_asset SET current_version_no = ?, lock_no = lock_no + 1, title = ?, updated_at = ? WHERE id = ?",
    ).run(next, title ?? asset.title, nowOf(actor).toISOString(), assetId);
    auditChange(
      tx,
      actor,
      "content_asset.save",
      { type: "content_asset", id: assetId },
      { version_no: next, source: v.source },
      { version_no: asset.current_version_no },
    );
  }

  create(actor: CatalogueActor, opportunityId: string, raw: unknown): AssetView {
    return audited(this.db, actor, "content_asset.create", "content_asset", null, () => {
      requirePermission(actor, "content.edit");
      const input = parseOrThrow(SaveVersionSchema, raw);
      const id = this.db.transaction((tx) =>
        this.createIn(tx, actor, opportunityId, input.title, {
          parts: input.parts,
          source: "human",
          changeReason: input.changeReason ?? null,
        }),
      );
      return this.view(this.db.raw, id, nowOf(actor));
    });
  }

  save(actor: CatalogueActor, assetId: string, raw: unknown): AssetView {
    return audited(this.db, actor, "content_asset.save", "content_asset", assetId, () => {
      requirePermission(actor, "content.edit");
      const input = parseOrThrow(SaveVersionSchema, raw);
      if (input.lockNo === undefined)
        throw refuse(400, ["lock_required"], "Send the lockNo you read.");
      this.db.transaction((tx) =>
        this.saveIn(
          tx,
          actor,
          assetId,
          input.lockNo,
          { parts: input.parts, source: "human", changeReason: input.changeReason ?? null },
          input.title,
        ),
      );
      return this.view(this.db.raw, assetId, nowOf(actor));
    });
  }

  get(actor: CatalogueActor, assetId: string): AssetView {
    return audited(this.db, actor, "content_asset.read", "content_asset", assetId, () => {
      requirePermission(actor, "content.read");
      if (!getAssetRow(this.db.raw, assetId)) throw notFound("unknown_asset", "content asset");
      return this.view(this.db.raw, assetId, nowOf(actor));
    });
  }

  /** Run the checks over statements without storing anything. */
  check(actor: CatalogueActor, raw: unknown): ContentCheckResult {
    return audited(this.db, actor, "content.check", "content_asset", null, () => {
      requirePermission(actor, "content.read");
      const input = parseOrThrow(CheckSchema, raw);
      const now = nowOf(actor);
      return this.db.transaction((tx) => {
        const offerAvailable = input.offerId
          ? (() => {
              const s = this.opportunities.offerState(tx, input.offerId!, now);
              return s.active && s.capacityAvailable;
            })()
          : true;
        return checkContent(input.parts, checkContext(tx, input.parts, now, offerAvailable));
      });
    });
  }

  review(actor: CatalogueActor, versionId: string, raw: unknown) {
    return audited(
      this.db,
      actor,
      "content_version.review",
      "content_asset_version",
      versionId,
      () => {
        requirePermission(actor, "content.approve");
        const input = parseOrThrow(ReviewSchema, raw);
        if (input.reason) guardFreeText({ reason: input.reason });
        const now = nowOf(actor);
        return this.db.transaction((tx) => {
          const v = getVersionRow(tx, versionId);
          if (!v) throw notFound("unknown_version", "content version");
          if (v.created_by === actor.userId) {
            throw refuse(403, ["approver_is_author"], "The author of a version cannot review it.");
          }
          if (input.decision === "rejected" && !input.reason) {
            throw refuse(422, ["reason_required"], "Say why the version is rejected.");
          }
          const result = this.checksOf(tx, v, now);
          if (input.decision === "approved" && result.blocking) {
            const codes = [
              ...new Set(
                result.findings.filter((f) => f.severity === "blocking").map((f) => f.code),
              ),
            ];
            throw new CatalogueRefusal(
              422,
              "Refused",
              ["blocking_findings", ...codes],
              [],
              "The version has blocking findings; resolve them before approving.",
            );
          }
          const id = uuidv7();
          const at = now.toISOString();
          tx.prepare(
            `INSERT INTO content_review (id, version_id, decision, findings_json, phrase_list_version, reason,
             reviewer_id, author_id, reviewed_at) VALUES (?,?,?,?,?,?,?,?,?)`,
          ).run(
            id,
            versionId,
            input.decision,
            JSON.stringify(result.findings),
            result.phraseListVersion,
            input.reason ?? null,
            actor.userId,
            v.created_by,
            at,
          );
          auditChange(
            tx,
            actor,
            "content_version.review",
            { type: "content_asset_version", id: versionId },
            {
              decision: input.decision,
              version_no: v.version_no,
              findings: result.findings.length,
            },
          );
          if (input.decision === "approved") {
            const asset = getAssetRow(tx, v.asset_id)!;
            emitContentApproved(tx, actor, {
              assetId: asset.id,
              versionNo: v.version_no,
              opportunityId: asset.opportunity_id,
            });
          }
          return {
            id,
            versionId,
            decision: input.decision,
            findings: result.findings,
            reason: input.reason ?? null,
            reviewerId: actor.userId as string,
            reviewedAt: at,
          };
        });
      },
    );
  }

  private checksOf(tx: Tx, v: VersionRow, now: Date): ContentCheckResult {
    const asset = getAssetRow(tx, v.asset_id)!;
    const opp = getOpportunityRow(tx, asset.opportunity_id)!;
    const offer = this.opportunities.offerState(tx, opp.offer_id, now);
    const parts = partsOf(v);
    return checkContent(
      parts,
      checkContext(tx, parts, now, offer.active && offer.capacityAvailable),
    );
  }

  private reviewStatus(tx: Tx, v: VersionRow, relies: { usable: boolean }[]): ReviewStatus {
    const last = tx
      .prepare(
        "SELECT decision FROM content_review WHERE version_id = ? ORDER BY reviewed_at DESC, rowid DESC LIMIT 1",
      )
      .get(v.id) as { decision: "approved" | "rejected" } | undefined;
    if (!last) return "needs_review";
    if (last.decision === "rejected") return "rejected";
    return relies.every((r) => r.usable) ? "approved" : "approval_lapsed";
  }

  versionView(tx: Tx, v: VersionRow, now: Date): VersionView {
    const at = now.toISOString();
    const relies = (
      tx
        .prepare(
          "SELECT DISTINCT claim_id FROM content_claim_link WHERE version_id = ? ORDER BY claim_id",
        )
        .all(v.id) as { claim_id: string }[]
    ).map((l) => {
      const c = getClaim(tx, l.claim_id);
      return { claimId: l.claim_id, usable: c ? claimUsable(tx, c, at) : false };
    });
    return {
      id: v.id,
      versionNo: v.version_no,
      parts: partsOf(v),
      textHash: v.text_hash,
      source: v.source,
      model: v.model,
      promptVersion: v.prompt_version,
      changeReason: v.change_reason,
      findings: this.checksOf(tx, v, now).findings,
      reviewStatus: this.reviewStatus(tx, v, relies),
      reliesOnClaims: relies,
      createdBy: v.created_by,
      createdAt: v.created_at,
    };
  }

  view(tx: Tx, assetId: string, now: Date): AssetView {
    const a = getAssetRow(tx, assetId)!;
    const versions = tx
      .prepare("SELECT * FROM content_asset_version WHERE asset_id = ? ORDER BY version_no")
      .all(assetId) as unknown as VersionRow[];
    return {
      id: a.id,
      opportunityId: a.opportunity_id,
      title: a.title,
      currentVersionNo: a.current_version_no,
      versions: versions.map((v) => this.versionView(tx, v, now)),
      lockNo: a.lock_no,
    };
  }

  /** For campaigns: an approved (and not lapsed) content version, or null. Read only. */
  approvedVersion(
    tx: Tx,
    assetId: string,
    versionNo: number,
    now: Date,
  ):
    | (VersionView & { assetId: string; opportunityId: string; offerId: string; authorId: string })
    | null {
    const v = versionByNo(tx, assetId, versionNo);
    if (!v) return null;
    const view = this.versionView(tx, v, now);
    if (view.reviewStatus !== "approved") return null;
    const asset = getAssetRow(tx, assetId)!;
    const opp = getOpportunityRow(tx, asset.opportunity_id)!;
    return {
      ...view,
      assetId,
      opportunityId: asset.opportunity_id,
      offerId: opp.offer_id,
      authorId: v.created_by,
    };
  }
}
