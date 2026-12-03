import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  APPROVAL_RULE_VERSION,
  buildRationale,
  campaignKind,
  campaignTransitionAllowed,
  RATIONALE_RULE_VERSION,
  type CampaignState,
  type EligibilityResult,
  type Rationale,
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
import { accountFacts } from "../accounts/index.js";
import { buyerRoleOf, contactById } from "../contacts/index.js";
import type { AssetService } from "../content/index.js";
import { hypothesisForContent } from "../hypotheses/index.js";
import {
  capacityOf,
  latestRecommendation,
  offerFacts,
  type ConsentReader,
} from "../offers/index.js";
import { signalsByIds } from "../signals/index.js";
import { auditChange, notFound, refuse, staleVersion } from "./actor.js";
import { eligibilityFor, lastSendCheck, storeCheck } from "./eligibility.js";
import { emitCampaignApproved } from "./events.js";
import type { MessageService, MessageView } from "./messages.js";
import {
  currentMessage,
  getCampaign,
  getRecipient,
  messagesOfCampaign,
  moveCampaign,
  recipientsOf,
  type CampaignRow,
  type RecipientRow,
} from "./repository.js";
import { activeIdentity } from "./settings.js";

// Campaigns (feature 009 US4, US5, US6; research R-07 to R-10). A campaign sends one approved content version
// for one offer and ICP. Every recipient carries a stored reason (why this person, offer and now, and what
// would change it) and an eligibility snapshot; ineligible contacts are kept as excluded with the rule and
// the date. Approval is a record over the exact message versions, by someone other than the author.

export const CreateCampaignSchema = z
  .object({
    name: z.string().trim().min(3).max(120),
    icpKey: z.string().min(1).max(40),
    offerId: z.string().min(1).max(100),
    assetId: z.string().min(1).max(100),
    contentVersionNo: z.number().int().min(1),
    hypothesisId: z.string().min(1).max(100).optional(),
  })
  .strict();
export const AddRecipientsSchema = z
  .object({
    contacts: z
      .array(
        z
          .object({ contactId: z.string().min(1).max(100), accountId: z.string().min(1).max(100) })
          .strict(),
      )
      .min(1)
      .max(100),
    lockNo: z.number().int().min(1),
  })
  .strict();
export const DecisionSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    reason: z.string().trim().min(3).max(300).optional(),
  })
  .strict();
export const CancelSchema = z.object({ reason: z.string().trim().min(3).max(300) }).strict();

export interface CampaignSettings {
  businessTimeZone: string;
  maxRecipients: number;
  sendingOn: () => boolean;
}

const EMPTY_PART = { text: "", evidenceRefs: [], contradictingRefs: [] };

export class CampaignService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly assets: AssetService,
    private readonly messages: MessageService,
    private readonly consent: ConsentReader,
    private readonly settings: CampaignSettings,
  ) {}

  create(actor: CatalogueActor, raw: unknown) {
    return audited(this.db, actor, "campaign.create", "campaign", null, () => {
      requirePermission(actor, "campaigns.edit");
      const input = parseOrThrow(CreateCampaignSchema, raw);
      guardFreeText({ name: input.name });
      const now = nowOf(actor);
      const id = uuidv7();
      this.db.transaction((tx) => {
        const offer = offerFacts(tx, input.offerId);
        if (!offer) throw notFound("unknown_offer", "offer");
        const version = this.assets.approvedVersion(tx, input.assetId, input.contentVersionNo, now);
        if (!version) {
          throw refuse(422, ["content_not_approved"], "Use an approved content version.");
        }
        if (version.offerId !== input.offerId) {
          throw refuse(
            422,
            ["content_offer_mismatch"],
            "The content was written for another offer.",
          );
        }
        const available = offer.status === "approved" || offer.status === "available";
        const cap = capacityOf(tx, input.offerId, now, this.settings.businessTimeZone);
        if (!available || cap.state === "exhausted") {
          throw new CatalogueRefusal(
            422,
            "Refused",
            ["offer_unavailable"],
            [],
            input.offerId !== "offer-5"
              ? "The offer is not available or is full. Alternative: offer-5 (the self-serve register), or wait for capacity."
              : "The offer is not available.",
          );
        }
        const previous = tx.prepare("SELECT offer_id, icp_key, state FROM campaign").all() as {
          offer_id: string;
          icp_key: string;
          state: CampaignState;
        }[];
        const kind = campaignKind(
          previous.map((p) => ({ offerId: p.offer_id, icpKey: p.icp_key, state: p.state })),
          input.offerId,
          input.icpKey,
        );
        const at = now.toISOString();
        tx.prepare(
          `INSERT INTO campaign (id, name, icp_key, offer_id, asset_id, content_version_no, hypothesis_id, kind,
             approval_reasons_json, state, lock_no, created_by, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,'draft',1,?,?,?)`,
        ).run(
          id,
          input.name,
          input.icpKey,
          input.offerId,
          input.assetId,
          input.contentVersionNo,
          input.hypothesisId ?? null,
          kind,
          JSON.stringify(kind === "first_time" ? ["first_time_campaign"] : []),
          actor.userId,
          at,
          at,
        );
        tx.prepare(
          `INSERT INTO campaign_history (id, campaign_id, from_state, to_state, reason, changed_by, changed_at)
           VALUES (?,?,NULL,'draft',NULL,?,?)`,
        ).run(uuidv7(), id, actor.userId, at);
        auditChange(
          tx,
          actor,
          "campaign.create",
          { type: "campaign", id },
          {
            kind,
            offer_id: input.offerId,
            content_version_no: input.contentVersionNo,
          },
        );
      });
      return this.view(this.db.raw, id, now);
    });
  }

  /** Build the stored reason for one contact (fixed templates over stored facts). */
  private rationaleFor(tx: Tx, c: CampaignRow, accountId: string, contactId: string, now: Date) {
    const account = accountFacts(tx, accountId);
    const offer = offerFacts(tx, c.offer_id);
    const hypothesisId =
      c.hypothesis_id ??
      (
        tx
          .prepare(
            "SELECT id FROM account_hypothesis WHERE account_id = ? AND acceptance = 'accepted' AND status IN ('validated','strengthening','untested') ORDER BY CASE status WHEN 'validated' THEN 0 ELSE 1 END, updated_at DESC LIMIT 1",
          )
          .get(accountId) as { id: string } | undefined
      )?.id ??
      null;
    const h = hypothesisId ? hypothesisForContent(tx, hypothesisId, now) : null;
    const hyp = h && h.accountId === accountId ? h : null;
    const freshest = hyp
      ? signalsByIds(tx, hyp.currentSupportingSignalIds, now)
          .filter((s) => s.approved && s.current)
          .sort((a, b) => b.observedAt.localeCompare(a.observedAt))[0]
      : undefined;
    const rec = latestRecommendation(tx, accountId, contactId);
    return buildRationale({
      contact: { id: contactId, buyerRole: buyerRoleOf(tx, accountId, contactId) },
      account: { id: accountId, name: account?.name ?? accountId },
      offer: {
        id: c.offer_id,
        name: offer?.name ?? null,
        capacityState: capacityOf(tx, c.offer_id, now, this.settings.businessTimeZone).state,
      },
      recommendation: rec
        ? { id: rec.id, outcome: rec.outcome, offerId: rec.offerId, createdAt: rec.createdAt }
        : null,
      hypothesis: hyp
        ? {
            id: hyp.id,
            category: hyp.category,
            status: hyp.status,
            stale: hyp.stale,
            supportingIds: hyp.currentSupportingSignalIds,
            contradictingIds: hyp.contradictingSignalIds,
          }
        : null,
      signal: freshest
        ? { id: freshest.id, typeKey: freshest.typeKey, observedAt: freshest.observedAt }
        : null,
    });
  }

  addRecipients(actor: CatalogueActor, campaignId: string, raw: unknown) {
    return audited(this.db, actor, "campaign.recipients.add", "campaign", campaignId, () => {
      requirePermission(actor, "campaigns.edit");
      const input = parseOrThrow(AddRecipientsSchema, raw);
      const now = nowOf(actor);
      const at = now.toISOString();
      this.db.transaction((tx) => {
        const c = getCampaign(tx, campaignId);
        if (!c) throw notFound("unknown_campaign", "campaign");
        if (c.lock_no !== input.lockNo) throw staleVersion();
        if (c.state !== "draft")
          throw refuse(409, ["campaign_not_draft"], "Recipients change only in draft.");
        if (!activeIdentity(tx))
          throw refuse(409, ["sender_not_configured"], "Save a sender identity first.");
        const existing = recipientsOf(tx, campaignId);
        const fresh = input.contacts.filter(
          (x) => !existing.some((r) => r.contact_id === x.contactId),
        );
        if (existing.length + fresh.length > this.settings.maxRecipients) {
          throw refuse(
            422,
            ["recipient_cap"],
            `A campaign has at most ${this.settings.maxRecipients} recipients.`,
          );
        }
        const refused: { contactId: string; code: string }[] = [];
        const added: string[] = [];
        for (const who of fresh) {
          const contact = contactById(tx, who.contactId);
          if (!contact || !accountFacts(tx, who.accountId)) {
            refused.push({ contactId: who.contactId, code: "unknown_contact" });
            continue;
          }
          const eligibility = eligibilityFor(tx, this.consent, { ...who, icpKey: c.icp_key });
          const rationale = this.rationaleFor(tx, c, who.accountId, who.contactId, now);
          if (eligibility.eligible && !rationale.ok) {
            refused.push({ contactId: who.contactId, code: rationale.code });
            continue;
          }
          const stored: Rationale = rationale.ok
            ? rationale.rationale
            : { person: EMPTY_PART, offer: EMPTY_PART, now: EMPTY_PART, wouldChange: EMPTY_PART };
          const id = uuidv7();
          const removed = tx
            .prepare("SELECT id FROM campaign_recipient WHERE campaign_id = ? AND contact_id = ?")
            .get(campaignId, who.contactId) as { id: string } | undefined;
          if (removed) {
            refused.push({ contactId: who.contactId, code: "recipient_removed" });
            continue;
          }
          tx.prepare(
            `INSERT INTO campaign_recipient (id, campaign_id, account_id, contact_id, state, rationale_json,
               rationale_rule_version, eligibility_snapshot_json, eligibility_rule_version, exclusion_codes_json,
               uses_uncertain_hypothesis, created_by, created_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          ).run(
            id,
            campaignId,
            who.accountId,
            who.contactId,
            eligibility.eligible ? "included" : "excluded",
            JSON.stringify(stored),
            RATIONALE_RULE_VERSION,
            JSON.stringify(eligibility),
            eligibility.ruleVersion,
            JSON.stringify(eligibility.reasons),
            rationale.ok && rationale.usesUncertainHypothesis ? 1 : 0,
            actor.userId,
            at,
          );
          storeCheck(tx, id, "build", eligibility, at);
          if (eligibility.eligible) {
            this.messages.renderFor(tx, actor, c, getRecipient(tx, id)!);
          }
          added.push(id);
        }
        if (added.length === 0 && refused.length > 0) {
          throw refuse(
            422,
            [...new Set(refused.map((r) => r.code))],
            "No contact could be added; each needs a stored reason.",
          );
        }
        tx.prepare("UPDATE campaign SET lock_no = lock_no + 1, updated_at = ? WHERE id = ?").run(
          at,
          campaignId,
        );
        auditChange(
          tx,
          actor,
          "campaign.recipients.add",
          { type: "campaign", id: campaignId },
          {
            added: added.length,
            refused: refused.map((r) => r.code),
          },
        );
      });
      return this.view(this.db.raw, campaignId, now);
    });
  }

  removeRecipient(actor: CatalogueActor, campaignId: string, recipientId: string) {
    return audited(this.db, actor, "campaign.recipients.remove", "campaign", campaignId, () => {
      requirePermission(actor, "campaigns.edit");
      const now = nowOf(actor);
      this.db.transaction((tx) => {
        const c = getCampaign(tx, campaignId);
        if (!c) throw notFound("unknown_campaign", "campaign");
        if (c.state !== "draft")
          throw refuse(409, ["campaign_not_draft"], "Recipients change only in draft.");
        const r = getRecipient(tx, recipientId);
        if (!r || r.campaign_id !== campaignId || r.removed_at)
          throw notFound("unknown_recipient", "recipient");
        tx.prepare("UPDATE campaign_recipient SET removed_at = ? WHERE id = ?").run(
          now.toISOString(),
          recipientId,
        );
        const m = currentMessage(tx, recipientId);
        if (m && m.state !== "superseded") {
          tx.prepare("UPDATE message SET state = 'superseded', updated_at = ? WHERE id = ?").run(
            now.toISOString(),
            m.id,
          );
        }
        tx.prepare("UPDATE campaign SET lock_no = lock_no + 1, updated_at = ? WHERE id = ?").run(
          now.toISOString(),
          campaignId,
        );
        auditChange(
          tx,
          actor,
          "campaign.recipients.remove",
          { type: "campaign", id: campaignId },
          {
            recipient_id: recipientId,
          },
        );
      });
      return this.view(this.db.raw, campaignId, now);
    });
  }

  /** Re-run eligibility for every recipient (build phase); a newly excluded recipient loses its message. */
  reevaluate(actor: CatalogueActor, campaignId: string) {
    return audited(this.db, actor, "campaign.evaluate", "campaign", campaignId, () => {
      requirePermission(actor, "campaigns.edit");
      const now = nowOf(actor);
      const at = now.toISOString();
      this.db.transaction((tx) => {
        const c = getCampaign(tx, campaignId);
        if (!c) throw notFound("unknown_campaign", "campaign");
        if (!["draft", "awaiting_approval"].includes(c.state)) {
          throw refuse(409, ["campaign_not_draft"], "Eligibility is re-evaluated until approval.");
        }
        let excluded = 0;
        for (const r of recipientsOf(tx, campaignId)) {
          const e = eligibilityFor(tx, this.consent, {
            accountId: r.account_id,
            contactId: r.contact_id,
            icpKey: c.icp_key,
          });
          storeCheck(tx, r.id, "build", e, at);
          tx.prepare(
            "UPDATE campaign_recipient SET eligibility_snapshot_json = ?, exclusion_codes_json = ?, state = ? WHERE id = ?",
          ).run(
            JSON.stringify(e),
            JSON.stringify(e.reasons),
            e.eligible && r.state === "included" ? "included" : e.eligible ? r.state : "excluded",
            r.id,
          );
          if (!e.eligible && r.state === "included") {
            excluded++;
            const m = currentMessage(tx, r.id);
            if (m && m.state !== "superseded") {
              tx.prepare(
                "UPDATE message SET state = 'superseded', updated_at = ? WHERE id = ?",
              ).run(at, m.id);
            }
          }
        }
        auditChange(
          tx,
          actor,
          "campaign.evaluate",
          { type: "campaign", id: campaignId },
          { newly_excluded: excluded },
        );
      });
      return this.view(this.db.raw, campaignId, now);
    });
  }

  submit(actor: CatalogueActor, campaignId: string) {
    return audited(this.db, actor, "campaign.submit", "campaign", campaignId, () => {
      requirePermission(actor, "campaigns.edit");
      const now = nowOf(actor);
      const at = now.toISOString();
      this.db.transaction((tx) => {
        const c = getCampaign(tx, campaignId);
        if (!c) throw notFound("unknown_campaign", "campaign");
        if (c.state !== "draft")
          throw refuse(409, ["campaign_not_draft"], "Only a draft is submitted.");
        const messages = messagesOfCampaign(tx, campaignId).filter((m) => m.state !== "superseded");
        if (messages.length === 0)
          throw refuse(422, ["no_recipients"], "Add at least one eligible recipient.");
        if (messages.some((m) => m.state === "blocked")) {
          throw refuse(422, ["message_blocked"], "Fix the blocked messages first.");
        }
        if (!activeIdentity(tx)?.verified) {
          throw refuse(409, ["sender_not_verified"], "Verify the sender identity first.");
        }
        const reasons = [
          ...new Set(messages.flatMap((m) => JSON.parse(m.approval_reasons_json) as string[])),
        ];
        const to: CampaignState = reasons.length > 0 ? "awaiting_approval" : "approved";
        for (const m of messages) {
          const needs = (JSON.parse(m.approval_reasons_json) as string[]).length > 0;
          tx.prepare("UPDATE message SET state = ?, updated_at = ? WHERE id = ?").run(
            needs ? "awaiting_approval" : "approved",
            at,
            m.id,
          );
        }
        tx.prepare("UPDATE campaign SET approval_reasons_json = ? WHERE id = ?").run(
          JSON.stringify(reasons),
          campaignId,
        );
        moveCampaign(tx, c, to, actor.userId as string, at);
        auditChange(
          tx,
          actor,
          "campaign.submit",
          { type: "campaign", id: campaignId },
          { state: to, reasons },
          {
            state: c.state,
          },
        );
      });
      return this.view(this.db.raw, campaignId, now);
    });
  }

  decide(actor: CatalogueActor, campaignId: string, raw: unknown) {
    return audited(this.db, actor, "campaign.approval", "campaign", campaignId, () => {
      requirePermission(actor, "campaigns.approve");
      const input = parseOrThrow(DecisionSchema, raw);
      if (input.reason) guardFreeText({ reason: input.reason });
      const now = nowOf(actor);
      const at = now.toISOString();
      this.db.transaction((tx) => {
        const c = getCampaign(tx, campaignId);
        if (!c) throw notFound("unknown_campaign", "campaign");
        if (c.state !== "awaiting_approval") {
          throw refuse(
            409,
            ["not_awaiting_approval"],
            "This campaign is not waiting for approval.",
          );
        }
        const messages = messagesOfCampaign(tx, campaignId).filter(
          (m) => m.state === "awaiting_approval",
        );
        const version = this.assets.approvedVersion(tx, c.asset_id, c.content_version_no, now);
        const authors = new Set([
          c.created_by,
          version?.authorId,
          ...messages.map((m) => m.author_id),
        ]);
        if (authors.has(actor.userId as string)) {
          throw refuse(
            403,
            ["approver_is_author"],
            "The author cannot approve. Ask another approver.",
          );
        }
        if (input.decision === "reject" && !input.reason) {
          throw refuse(422, ["reason_required"], "Say why the campaign is rejected.");
        }
        if (input.decision === "approve" && !version) {
          throw refuse(409, ["content_not_approved"], "The content version is no longer approved.");
        }
        const id = uuidv7();
        tx.prepare(
          `INSERT INTO message_approval (id, campaign_id, decision, approver_id, author_id, reasons_json, rule_version,
             content_asset_id, content_version_no, claims_json, reason, decided_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        ).run(
          id,
          campaignId,
          input.decision,
          actor.userId,
          c.created_by,
          c.approval_reasons_json,
          APPROVAL_RULE_VERSION,
          c.asset_id,
          c.content_version_no,
          JSON.stringify(version?.reliesOnClaims.map((r) => r.claimId) ?? []),
          input.reason ?? null,
          at,
        );
        const link = tx.prepare(
          "INSERT INTO message_approval_message (approval_id, message_id, text_hash) VALUES (?,?,?)",
        );
        for (const m of messages) {
          link.run(id, m.id, m.text_hash);
          tx.prepare("UPDATE message SET state = ?, updated_at = ? WHERE id = ?").run(
            input.decision === "approve" ? "approved" : "draft",
            at,
            m.id,
          );
        }
        moveCampaign(
          tx,
          c,
          input.decision === "approve" ? "approved" : "draft",
          actor.userId as string,
          at,
          input.reason ?? null,
        );
        auditChange(
          tx,
          actor,
          "campaign.approval",
          { type: "campaign", id: campaignId },
          {
            decision: input.decision,
            approval_id: id,
            messages: messages.length,
          },
        );
        if (input.decision === "approve")
          emitCampaignApproved(tx, { ...actor, now: actor.now }, campaignId, id);
      });
      return this.view(this.db.raw, campaignId, now);
    });
  }

  cancel(actor: CatalogueActor, campaignId: string, raw: unknown) {
    return audited(this.db, actor, "campaign.cancel", "campaign", campaignId, () => {
      requirePermission(actor, "campaigns.edit");
      const input = parseOrThrow(CancelSchema, raw);
      guardFreeText({ reason: input.reason });
      const now = nowOf(actor);
      this.db.transaction((tx) => {
        const c = getCampaign(tx, campaignId);
        if (!c) throw notFound("unknown_campaign", "campaign");
        if (!campaignTransitionAllowed(c.state, "cancelled")) {
          throw refuse(
            409,
            ["campaign_not_cancellable"],
            "A campaign that has started sending cannot be cancelled.",
          );
        }
        moveCampaign(tx, c, "cancelled", actor.userId as string, now.toISOString(), input.reason);
        auditChange(
          tx,
          actor,
          "campaign.cancel",
          { type: "campaign", id: campaignId },
          { state: "cancelled" },
          {
            state: c.state,
          },
        );
      });
      return this.view(this.db.raw, campaignId, now);
    });
  }

  list(actor: CatalogueActor, rawQuery: unknown) {
    return audited(this.db, actor, "campaign.list", "campaign", null, () => {
      requirePermission(actor, "campaigns.read");
      const q = z
        .object({ state: z.string().max(40).optional(), kind: z.string().max(20).optional() })
        .strip()
        .parse(rawQuery ?? {});
      const rows = this.db.raw
        .prepare(
          "SELECT id FROM campaign WHERE (? IS NULL OR state = ?) AND (? IS NULL OR kind = ?) ORDER BY created_at DESC, id DESC LIMIT 200",
        )
        .all(q.state ?? null, q.state ?? null, q.kind ?? null, q.kind ?? null) as { id: string }[];
      return rows.map((r) => this.view(this.db.raw, r.id, nowOf(actor)));
    });
  }

  get(actor: CatalogueActor, campaignId: string) {
    return audited(this.db, actor, "campaign.read", "campaign", campaignId, () => {
      requirePermission(actor, "campaigns.read");
      if (!getCampaign(this.db.raw, campaignId)) throw notFound("unknown_campaign", "campaign");
      return this.view(this.db.raw, campaignId, nowOf(actor));
    });
  }

  view(tx: Tx, campaignId: string, now: Date) {
    const c = getCampaign(tx, campaignId)!;
    const recipients = recipientsOf(tx, campaignId).map((r: RecipientRow) => ({
      id: r.id,
      accountId: r.account_id,
      contactId: r.contact_id,
      displayName: null,
      state: r.state,
      rationale: JSON.parse(r.rationale_json) as Rationale,
      usesUncertainHypothesis: r.uses_uncertain_hypothesis === 1,
      eligibility: JSON.parse(r.eligibility_snapshot_json) as EligibilityResult,
      lastSendCheck: lastSendCheck(tx, r.id),
    }));
    const approval = tx
      .prepare(
        "SELECT * FROM message_approval WHERE campaign_id = ? ORDER BY decided_at DESC, rowid DESC LIMIT 1",
      )
      .get(campaignId) as
      | {
          id: string;
          decision: "approve" | "reject";
          approver_id: string;
          author_id: string;
          reasons_json: string;
          rule_version: string;
          content_version_no: number;
          claims_json: string;
          reason: string | null;
          decided_at: string;
        }
      | undefined;
    const notices = new Set<string>();
    if (!this.settings.sendingOn()) notices.add("sending_off");
    if (!activeIdentity(tx)?.verified) notices.add("sender_not_verified");
    if (!this.assets.approvedVersion(tx, c.asset_id, c.content_version_no, now))
      notices.add("claim_lapsed");
    if (capacityOf(tx, c.offer_id, now, this.settings.businessTimeZone).state === "exhausted") {
      notices.add("capacity_exhausted");
    }
    const current = messagesOfCampaign(tx, campaignId);
    if (
      ["approved", "sending"].includes(c.state) &&
      current.some((m) => ["draft", "blocked"].includes(m.state))
    ) {
      notices.add("approval_voided");
    }
    if (current.some((m) => m.state === "queued" && m.attempts >= this.maxAttempts()))
      notices.add("provider_unavailable");
    return {
      id: c.id,
      name: c.name,
      icpKey: c.icp_key,
      offerId: c.offer_id,
      assetId: c.asset_id,
      contentVersionNo: c.content_version_no,
      hypothesisId: c.hypothesis_id,
      kind: c.kind,
      approvalReasons: JSON.parse(c.approval_reasons_json) as string[],
      state: c.state,
      recipients,
      approval: approval
        ? {
            id: approval.id,
            campaignId,
            decision: approval.decision,
            approverId: approval.approver_id,
            authorId: approval.author_id,
            reasons: JSON.parse(approval.reasons_json) as string[],
            ruleVersion: approval.rule_version,
            contentVersionNo: approval.content_version_no,
            claims: JSON.parse(approval.claims_json) as string[],
            messageIds: (
              tx
                .prepare("SELECT message_id FROM message_approval_message WHERE approval_id = ?")
                .all(approval.id) as {
                message_id: string;
              }[]
            ).map((m) => m.message_id),
            reason: approval.reason,
            decidedAt: approval.decided_at,
          }
        : null,
      notices: [...notices],
      lockNo: c.lock_no,
      createdBy: c.created_by,
      createdAt: c.created_at,
    };
  }

  /** Set by the send stack so the campaign shows `provider_unavailable` after that many tries. */
  maxAttemptsValue = 5;
  private maxAttempts(): number {
    return this.maxAttemptsValue;
  }

  messagesView(tx: Tx, campaignId: string, now: Date): MessageView[] {
    return messagesOfCampaign(tx, campaignId).map((m) => this.messages.view(tx, m, now));
  }
}
