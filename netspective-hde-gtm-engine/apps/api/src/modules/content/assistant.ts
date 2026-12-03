import type { ContentDraft } from "@gtm/ai-contracts";
import type { SqliteDatabase } from "@gtm/db";
import {
  guardValue,
  normaliseForCompare,
  PartsSchema,
  type Parts,
  type Statement,
} from "@gtm/domain";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import {
  auditedAsync,
  CatalogueRefusal,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { recordAudit } from "../audit/index.js";
import { usableClaimRecords } from "../claims/index.js";
import { hypothesisForContent } from "../hypotheses/index.js";
import { offerFacts } from "../offers/index.js";
import { buildModelInput } from "../providers/index.js";
import { signalsByIds } from "../signals/index.js";
import { notFound } from "./actor.js";
import type { AssetService, AssetView } from "./assets.js";
import { callContentModel, type ContentModelDeps } from "./model.js";
import { getOpportunityRow } from "./opportunities.js";

// The content assistant (feature 009 US2, research R-06). It drafts a version from the opportunity, the
// usable claims and the public evidence only. The verifier keeps a fact only when it is one of the supplied
// claims word for word, and drops a personal line with no allowed input; what it drops is counted and
// shown. The draft is stored as a normal version (source assistant) that needs a person's review; the same
// deterministic checks run on it. Patient-like output is refused and nothing is stored.

export const DraftRequestSchema = z
  .object({ assetId: z.string().min(1).max(100).optional() })
  .strict();

export class ContentAssistant {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly model: ContentModelDeps,
    private readonly assets: AssetService,
  ) {}

  async requestDraft(
    actor: CatalogueActor,
    opportunityId: string,
    raw: unknown,
  ): Promise<AssetView> {
    return auditedAsync(
      this.db,
      actor,
      "content_draft.request",
      "content_opportunity",
      opportunityId,
      async () => {
        requirePermission(actor, "content.edit");
        const input = parseOrThrow(DraftRequestSchema, raw ?? {});
        const now = nowOf(actor);
        const ctx = this.db.transaction((tx) => {
          const opp = getOpportunityRow(tx, opportunityId);
          if (!opp) throw notFound("unknown_opportunity", "content opportunity");
          const claims = usableClaimRecords(tx, now.toISOString()).slice(0, 50);
          const sources = tx
            .prepare(
              "SELECT kind, ref_id FROM content_opportunity_source WHERE opportunity_id = ? AND role = 'supporting'",
            )
            .all(opportunityId) as { kind: string; ref_id: string }[];
          const signalIds = new Set<string>();
          for (const s of sources) {
            if (s.kind === "signal") signalIds.add(s.ref_id);
            if (s.kind === "hypothesis") {
              for (const id of hypothesisForContent(tx, s.ref_id, now)
                ?.currentSupportingSignalIds ?? []) {
                signalIds.add(id);
              }
            }
          }
          const evidence = signalsByIds(tx, [...signalIds], now)
            .filter((s) => s.approved && s.current)
            .slice(0, 50)
            .map((s) => ({ id: s.id, text: s.observation }));
          return {
            opp,
            claims,
            evidence,
            offerKey: offerFacts(tx, opp.offer_id)?.key ?? "unknown",
          };
        });
        const result = await callContentModel<ContentDraft>(this.db, this.model, actor, {
          promptName: "content-draft",
          contextId: `content-draft:${opportunityId}`,
          input: buildModelInput({
            account: { name: "content", type: "content" },
            sources: [],
            signalObservations: [],
            content: {
              opportunityId,
              offerKey: ctx.offerKey,
              personaRole: ctx.opp.persona_key,
              substantivePoint: ctx.opp.substantive_point,
              claims: ctx.claims.map((c) => ({ id: c.id, text: c.text })),
              evidence: ctx.evidence,
            },
            reference: { signalTypeKeys: [], categoryKeys: [], capabilityKeys: [] },
          }),
        });
        if (!result.ok) {
          throw new CatalogueRefusal(
            503,
            "No draft",
            ["ai_unavailable", result.code],
            [],
            result.notice,
          );
        }
        const data = result.data;
        if (guardValue(data).decision !== "allow") {
          this.auditRejected(actor, opportunityId, ["phi_guard"]);
          throw new CatalogueRefusal(
            422,
            "Draft refused",
            ["phi_guard"],
            [],
            "The draft looked like patient information and was not stored.",
          );
        }
        if (data.entityIds.opportunityId !== opportunityId) {
          this.auditRejected(actor, opportunityId, ["entity_mismatch"]);
          throw new CatalogueRefusal(
            503,
            "No draft",
            ["ai_unavailable"],
            [],
            "The assistant's answer was not usable.",
          );
        }
        const byId = new Map(ctx.claims.map((c) => [c.id, c]));
        const codes = new Set<string>();
        let dropped = 0;
        const keep = (list: ContentDraft["core"], personal: boolean): Statement[] =>
          list.flatMap((s): Statement[] => {
            if (s.kind === "fact") {
              const claim = s.claimId ? byId.get(s.claimId) : undefined;
              if (!claim || normaliseForCompare(claim.text) !== normaliseForCompare(s.text)) {
                dropped++;
                codes.add("claim_not_supplied");
                return [];
              }
              return [
                {
                  id: s.ref,
                  kind: s.kind,
                  text: s.text,
                  claimId: claim.id,
                  claimVersionNo: claim.versionNo,
                },
              ];
            }
            if (personal && !(s.inputs && s.inputs.length > 0)) {
              dropped++;
              codes.add("personalisation_no_input");
              return [];
            }
            return [
              { id: s.ref, kind: s.kind, text: s.text, ...(s.inputs ? { inputs: s.inputs } : {}) },
            ];
          });
        const parts: Parts = PartsSchema.parse({
          core: keep(data.core, false),
          persona: keep(data.persona, true),
          account: keep(data.account, true),
        });
        const ai = {
          invocationId: result.invocation.id,
          model: result.invocation.model,
          promptVersion: result.invocation.promptVersion,
          schemaVersion: result.invocation.schemaVersion,
        };
        const assetId = this.db.transaction((tx) => {
          if (input.assetId) {
            this.assets.saveIn(tx, actor, input.assetId, undefined, {
              parts,
              source: "assistant",
              changeReason: "Drafted by the content assistant",
              ai,
            });
            return input.assetId;
          }
          return this.assets.createIn(tx, actor, opportunityId, undefined, {
            parts,
            source: "assistant",
            changeReason: null,
            ai,
          });
        });
        if (dropped > 0)
          this.auditRejected(actor, opportunityId, [...codes], "content_draft.verifier");
        return {
          ...this.assets.view(this.db.raw, assetId, nowOf(actor)),
          assistant: { dropped, codes: [...codes] },
        };
      },
    );
  }

  private auditRejected(
    actor: CatalogueActor,
    id: string,
    codes: string[],
    action = "content_draft.rejected",
  ) {
    this.db.transaction((tx) =>
      recordAudit(
        tx,
        {
          actorId: actor.userId,
          actorType: actor.actorType,
          action,
          entityType: "content_opportunity",
          entityId: id,
          outcome: "denied",
          after: { codes },
          correlationId: actor.correlationId,
        },
        actor.now,
      ),
    );
  }
}
