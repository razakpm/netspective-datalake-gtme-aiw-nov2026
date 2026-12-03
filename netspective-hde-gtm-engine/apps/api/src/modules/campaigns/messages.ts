import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  approvalReasons,
  checkContent,
  checkMessage,
  coverState,
  issueToken,
  renderMessage,
  StatementSchema,
  tokenHash,
  type CoverState,
  type Finding,
  type Statement,
} from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import {
  audited,
  guardFreeText,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { accountFacts } from "../accounts/index.js";
import { getClaim } from "../claims/index.js";
import type { AssetService } from "../content/index.js";
import { checkContextFor } from "../content/index.js";
import { currentFit } from "../icp/index.js";
import { auditChange, notFound, refuse } from "./actor.js";
import {
  approvedHashes,
  currentMessage,
  getCampaign,
  getMessage,
  getRecipient,
  messagesOfCampaign,
  type CampaignRow,
  type MessageRow,
  type RecipientRow,
} from "./repository.js";
import { activeIdentity, approvedPolicy, identityFacts, maxLinksOf } from "./settings.js";

// Messages (feature 009 US6 and US8, research R-10, R-11, R-12): one rendered, checked message per included
// recipient, built from the campaign's content version, the recipient's personal lines, the active sender
// identity and the unsubscribe token. A failing message is stored `blocked` with its findings. A change is a
// new message version; the earlier row becomes `superseded` and no approval covers the new one.

export const EditPersonalSchema = z
  .object({
    personal: z.array(StatementSchema).max(20),
    changeReason: z.string().trim().min(3).max(300).optional(),
  })
  .strict();

export interface MessageSettings {
  unsubscribeKey: string;
  publicBaseUrl: string;
}

export interface MessageView {
  id: string;
  campaignRecipientId: string;
  messageVersion: number;
  state: string;
  subject: string;
  html: string;
  text: string;
  personal: Statement[];
  headerNames: string[];
  findings: Finding[];
  approvalReasons: string[];
  covered: boolean;
  skipCode: string | null;
  providerMessageId: string | null;
  deliveryEvents: { kind: string; code: string | null; occurredAt: string }[];
}

export class MessageService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly assets: AssetService,
    private readonly settings: MessageSettings,
  ) {}

  urls(recipientId: string) {
    const token = issueToken(recipientId, this.settings.unsubscribeKey);
    const base = this.settings.publicBaseUrl.replace(/\/$/, "");
    return {
      token,
      visible: `${base}/public/unsubscribe/${token}`,
      oneClick: `${base}/api/v1/public/unsubscribe/${token}`,
    };
  }

  /** Render, check and store the next version of a recipient's message. The caller holds the transaction. */
  renderFor(
    tx: Tx,
    actor: CatalogueActor,
    campaign: CampaignRow,
    recipient: RecipientRow,
    personalOverride?: Statement[],
  ): MessageRow {
    const now = nowOf(actor);
    const at = now.toISOString();
    const version = this.assets.approvedVersion(
      tx,
      campaign.asset_id,
      campaign.content_version_no,
      now,
    );
    if (!version)
      throw refuse(
        409,
        ["content_not_approved"],
        "The campaign's content version is not approved.",
      );
    const identity = activeIdentity(tx);
    if (!identity) throw refuse(409, ["sender_not_configured"], "Save a sender identity first.");
    const account = accountFacts(tx, recipient.account_id)!;
    const previous = currentMessage(tx, recipient.id);
    const personal =
      personalOverride ??
      (previous
        ? (JSON.parse(previous.personal_json) as Statement[])
        : [...version.parts.persona, ...version.parts.account]);

    // The unsubscribe token: one per recipient, reused by every message version; only its hash is stored.
    const urls = this.urls(recipient.id);
    tx.prepare(
      "INSERT OR IGNORE INTO unsubscribe_token (id, campaign_recipient_id, token_hash, issued_at) VALUES (?,?,?,?)",
    ).run(uuidv7(), recipient.id, tokenHash(urls.token), at);

    const assetTitle = (
      tx.prepare("SELECT title FROM content_asset WHERE id = ?").get(campaign.asset_id) as {
        title: string;
      }
    ).title;
    const rendered = renderMessage({
      subject: assetTitle,
      parts: { core: version.parts.core, persona: [], account: [] },
      personal,
      identity: identityFacts(identity),
      unsubscribeUrl: urls.visible,
      oneClickUrl: urls.oneClick,
      reason: `your role at ${account.name} relates to this topic.`,
    });
    // The content checks over the personal lines (with the account name), and the message checks.
    const personalParts = { core: version.parts.core, persona: [], account: personal };
    const contentFindings = checkContent(
      personalParts,
      checkContextFor(tx, personalParts, now, true, [account.name]),
    ).findings.filter((f) => personal.some((p) => p.id === f.statementId));
    const messageFindings = checkMessage(
      rendered,
      identityFacts(identity),
      { maxLinks: maxLinksOf(approvedPolicy(tx)) },
      urls.visible,
    );
    const findings: Finding[] = [...contentFindings, ...messageFindings];
    const fit = currentFit(tx, recipient.account_id);
    const reasons = approvalReasons({
      campaignKind: campaign.kind,
      personalised: personal.length > 0,
      strongFit: fit.fit === "strong",
      accountNamed:
        rendered.text.includes(account.name) && personal.some((p) => p.text.includes(account.name)),
      caseStudyClaim: version.reliesOnClaims.some(
        (c) => getClaim(tx, c.claimId)?.effectiveClass === "customer_identity",
      ),
      uncertainHypothesis: recipient.uses_uncertain_hypothesis === 1,
    });

    if (previous && previous.state !== "superseded") {
      tx.prepare("UPDATE message SET state = 'superseded', updated_at = ? WHERE id = ?").run(
        at,
        previous.id,
      );
    }
    const id = uuidv7();
    tx.prepare(
      `INSERT INTO message (id, campaign_recipient_id, message_version, content_asset_id, content_version_no,
         sender_identity_id, subject, html, text, personal_json, headers_json, text_hash, findings_json,
         approval_reasons_json, author_id, state, attempts, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?)`,
    ).run(
      id,
      recipient.id,
      (previous?.message_version ?? 0) + 1,
      campaign.asset_id,
      campaign.content_version_no,
      identity.id,
      rendered.subject,
      rendered.html,
      rendered.text,
      JSON.stringify(personal),
      JSON.stringify(rendered.headers),
      rendered.textHash,
      JSON.stringify(findings),
      JSON.stringify(reasons),
      personalOverride ? (actor.userId as string) : (previous?.author_id ?? campaign.created_by),
      findings.length > 0 ? "blocked" : "draft",
      actor.userId,
      at,
      at,
    );
    return getMessage(tx, id)!;
  }

  /** Whether an approval covers the message's exact version (or none is needed). A new sender identity
   * version or a content version that stopped being approved voids the cover. */
  cover(tx: Tx, m: MessageRow, now: Date): CoverState {
    const reasons = JSON.parse(m.approval_reasons_json) as string[];
    const identityCurrent = activeIdentity(tx)?.id === m.sender_identity_id;
    const contentOk =
      this.assets.approvedVersion(tx, m.content_asset_id, m.content_version_no, now) !== null;
    const state = coverState({
      needsApproval: reasons.length > 0,
      messageHash: m.text_hash,
      approvedHashes: approvedHashes(tx, m.id),
      contentStillApproved: contentOk && identityCurrent,
    });
    return state === "not_needed" && !identityCurrent ? "stale" : state;
  }

  campaignOf(tx: Tx, m: MessageRow): CampaignRow | undefined {
    const r = getRecipient(tx, m.campaign_recipient_id);
    return r ? getCampaign(tx, r.campaign_id) : undefined;
  }

  view(tx: Tx, m: MessageRow, now: Date): MessageView {
    const c = this.cover(tx, m, now);
    return {
      id: m.id,
      campaignRecipientId: m.campaign_recipient_id,
      messageVersion: m.message_version,
      state: m.state,
      subject: m.subject,
      html: m.html,
      text: m.text,
      personal: JSON.parse(m.personal_json) as Statement[],
      headerNames: Object.keys(JSON.parse(m.headers_json) as Record<string, string>),
      findings: JSON.parse(m.findings_json) as Finding[],
      approvalReasons: JSON.parse(m.approval_reasons_json) as string[],
      covered: c === "covered" || c === "not_needed",
      skipCode: m.skip_code,
      providerMessageId: m.provider_message_id,
      deliveryEvents: (
        tx
          .prepare(
            "SELECT kind, code, occurred_at FROM delivery_event WHERE message_id = ? ORDER BY occurred_at",
          )
          .all(m.id) as { kind: string; code: string | null; occurred_at: string }[]
      ).map((e) => ({ kind: e.kind, code: e.code, occurredAt: e.occurred_at })),
    };
  }

  list(actor: CatalogueActor, campaignId: string): MessageView[] {
    return audited(this.db, actor, "message.list", "campaign", campaignId, () => {
      requirePermission(actor, "campaigns.read");
      if (!getCampaign(this.db.raw, campaignId)) throw notFound("unknown_campaign", "campaign");
      return messagesOfCampaign(this.db.raw, campaignId).map((m) =>
        this.view(this.db.raw, m, nowOf(actor)),
      );
    });
  }

  get(actor: CatalogueActor, id: string): MessageView {
    return audited(this.db, actor, "message.read", "message", id, () => {
      requirePermission(actor, "campaigns.read");
      const m = getMessage(this.db.raw, id);
      if (!m) throw notFound("unknown_message", "message");
      return this.view(this.db.raw, m, nowOf(actor));
    });
  }

  editPersonalisation(actor: CatalogueActor, messageId: string, raw: unknown): MessageView {
    return audited(this.db, actor, "message.personalisation", "message", messageId, () => {
      requirePermission(actor, "campaigns.edit");
      const input = parseOrThrow(EditPersonalSchema, raw);
      guardFreeText({ personal: input.personal.map((p) => p.text) });
      return this.db.transaction((tx) => {
        const m = getMessage(tx, messageId);
        if (!m) throw notFound("unknown_message", "message");
        const recipient = getRecipient(tx, m.campaign_recipient_id)!;
        const campaign = getCampaign(tx, recipient.campaign_id)!;
        if (!["draft", "awaiting_approval", "approved"].includes(campaign.state)) {
          throw refuse(409, ["campaign_not_editable"], "This campaign can no longer be changed.");
        }
        const current = currentMessage(tx, recipient.id)!;
        if (current.id !== m.id)
          throw refuse(409, ["stale_version"], "A newer version of this message exists.");
        if (!["draft", "blocked", "awaiting_approval", "approved"].includes(m.state)) {
          throw refuse(409, ["message_not_editable"], "This message can no longer be changed.");
        }
        const next = this.renderFor(tx, actor, campaign, recipient, input.personal);
        auditChange(
          tx,
          actor,
          "message.personalisation",
          { type: "message", id: next.id },
          {
            message_version: next.message_version,
            state: next.state,
          },
          { message_version: m.message_version },
        );
        return this.view(tx, next, nowOf(actor));
      });
    });
  }
}
