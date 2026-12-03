import type { SqliteDatabase, Tx } from "@gtm/db";
import type { SenderIdentityFacts } from "@gtm/domain";
import type { EmailProvider } from "@gtm/providers";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import {
  audited,
  auditedAsync,
  guardFreeText,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { auditChange, notFound, refuse } from "./actor.js";

// Sender identity and the email-compliance policy (feature 009 US8, research R-17). The identity is
// append-only versions; the latest version is active, and only a verified one (checked through the provider)
// can send. A new version voids approvals made against the old one (messages carry the identity version).
// The policy is versioned data, proposed by one person and approved by a different holder of
// email.settings.approve. Nothing here ever returns a secret.

const HOST = /^(?=.{4,120}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;
export const SaveIdentitySchema = z
  .object({
    fromName: z.string().trim().min(2).max(120),
    sendingSubdomain: z.string().trim().toLowerCase().regex(HOST),
    replyTo: z.string().trim().toLowerCase().email().max(200),
    postalAddress: z.string().trim().min(10).max(300),
  })
  .strict();
export const ProposePolicySchema = z
  .object({
    coveredJurisdictions: z
      .array(z.string().regex(/^[A-Z]{2}$/))
      .min(1)
      .max(20),
    rules: z.record(z.string(), z.unknown()),
    rationale: z.string().trim().min(10).max(500),
  })
  .strict();

export interface IdentityView {
  id: string;
  versionNo: number;
  fromName: string;
  sendingSubdomain: string;
  replyTo: string;
  postalAddress: string;
  verified: boolean;
  dkimVerified: boolean;
  checkedAt: string | null;
}
export interface PolicyView {
  id: string;
  versionNo: number;
  coveredJurisdictions: string[];
  rules: Record<string, unknown>;
  rationale: string;
  status: "proposed" | "approved";
  proposedBy: string;
  proposedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
}

interface IdentityRow {
  id: string;
  version_no: number;
  from_name: string;
  sending_subdomain: string;
  reply_to: string;
  postal_address: string;
}
interface PolicyRow {
  id: string;
  version_no: number;
  covered_jurisdictions_json: string;
  rules_json: string;
  rationale: string;
  status: "proposed" | "approved";
  proposed_by: string;
  proposed_at: string;
  approved_by: string | null;
  approved_at: string | null;
}

/** The active (latest) sender identity, with its latest check. */
export function activeIdentity(tx: Tx): IdentityView | null {
  const row = tx.prepare("SELECT * FROM sender_identity ORDER BY version_no DESC LIMIT 1").get() as
    IdentityRow | undefined;
  if (!row) return null;
  const check = tx
    .prepare(
      "SELECT verified, dkim_verified, checked_at FROM sender_identity_check WHERE identity_id = ? ORDER BY checked_at DESC, rowid DESC LIMIT 1",
    )
    .get(row.id) as { verified: number; dkim_verified: number; checked_at: string } | undefined;
  return {
    id: row.id,
    versionNo: row.version_no,
    fromName: row.from_name,
    sendingSubdomain: row.sending_subdomain,
    replyTo: row.reply_to,
    postalAddress: row.postal_address,
    verified: check?.verified === 1,
    dkimVerified: check?.dkim_verified === 1,
    checkedAt: check?.checked_at ?? null,
  };
}
export const identityFacts = (i: IdentityView): SenderIdentityFacts => ({
  fromName: i.fromName,
  sendingSubdomain: i.sendingSubdomain,
  replyTo: i.replyTo,
  postalAddress: i.postalAddress,
});

const policyView = (r: PolicyRow): PolicyView => ({
  id: r.id,
  versionNo: r.version_no,
  coveredJurisdictions: JSON.parse(r.covered_jurisdictions_json) as string[],
  rules: JSON.parse(r.rules_json) as Record<string, unknown>,
  rationale: r.rationale,
  status: r.status,
  proposedBy: r.proposed_by,
  proposedAt: r.proposed_at,
  approvedBy: r.approved_by,
  approvedAt: r.approved_at,
});

/** The approved policy in force (the highest approved version). */
export function approvedPolicy(tx: Tx): PolicyView | null {
  const r = tx
    .prepare(
      "SELECT * FROM email_compliance_policy WHERE status = 'approved' ORDER BY version_no DESC LIMIT 1",
    )
    .get() as PolicyRow | undefined;
  return r ? policyView(r) : null;
}
export const maxLinksOf = (p: PolicyView | null): number =>
  typeof p?.rules["maxLinks"] === "number" ? (p.rules["maxLinks"] as number) : 5;

export interface SettingsDeps {
  provider: EmailProvider;
  sendingOn: () => boolean;
  limits: { perSecond: number; perHour: number; perDomainPerHour: number };
}

export class EmailSettingsService {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly deps: SettingsDeps,
  ) {}

  status(actor: CatalogueActor) {
    return audited(this.db, actor, "email.status.read", "email_settings", null, () => {
      requirePermission(actor, "campaigns.read");
      const identity = activeIdentity(this.db.raw);
      const policy = approvedPolicy(this.db.raw);
      return {
        sendingOn: this.deps.sendingOn(),
        provider: this.deps.provider.name,
        senderVerified: identity?.verified ?? false,
        ...(policy
          ? { policyVersionNo: policy.versionNo, coveredJurisdictions: policy.coveredJurisdictions }
          : {}),
        limits: this.deps.limits,
      };
    });
  }

  getIdentity(actor: CatalogueActor): IdentityView {
    return audited(this.db, actor, "sender_identity.read", "sender_identity", null, () => {
      requirePermission(actor, "campaigns.read");
      const identity = activeIdentity(this.db.raw);
      if (!identity) throw notFound("no_sender_identity", "sender identity");
      return identity;
    });
  }

  saveIdentity(actor: CatalogueActor, raw: unknown): IdentityView {
    return audited(this.db, actor, "sender_identity.save", "sender_identity", null, () => {
      requirePermission(actor, "email.settings.manage");
      const input = parseOrThrow(SaveIdentitySchema, raw);
      guardFreeText({ fromName: input.fromName, postalAddress: input.postalAddress });
      if (!input.sendingSubdomain.includes(".") || input.sendingSubdomain.split(".").length < 3) {
        throw refuse(
          422,
          ["sending_domain_not_subdomain"],
          "Use a subdomain of an organisation domain for sending.",
        );
      }
      if (
        !input.replyTo.endsWith(`@${input.sendingSubdomain.split(".").slice(1).join(".")}`) &&
        !input.replyTo.endsWith(`@${input.sendingSubdomain}`)
      ) {
        throw refuse(
          422,
          ["reply_to_mismatch"],
          "The reply-to must be a mailbox of the same organisation domain.",
        );
      }
      return this.db.transaction((tx) => {
        const next =
          ((
            tx.prepare("SELECT MAX(version_no) v FROM sender_identity").get() as {
              v: number | null;
            }
          ).v ?? 0) + 1;
        const id = uuidv7();
        tx.prepare(
          `INSERT INTO sender_identity (id, version_no, from_name, sending_subdomain, reply_to, postal_address, created_by, created_at)
           VALUES (?,?,?,?,?,?,?,?)`,
        ).run(
          id,
          next,
          input.fromName,
          input.sendingSubdomain,
          input.replyTo,
          input.postalAddress,
          actor.userId,
          nowOf(actor).toISOString(),
        );
        auditChange(
          tx,
          actor,
          "sender_identity.save",
          { type: "sender_identity", id },
          { version_no: next },
        );
        return activeIdentity(tx)!;
      });
    });
  }

  async verify(actor: CatalogueActor): Promise<IdentityView> {
    return auditedAsync(
      this.db,
      actor,
      "sender_identity.verify",
      "sender_identity",
      null,
      async () => {
        requirePermission(actor, "email.settings.manage");
        const identity = activeIdentity(this.db.raw);
        if (!identity) throw notFound("no_sender_identity", "sender identity");
        const r = await this.deps.provider.checkDomain(identity.sendingSubdomain);
        if (!r.ok)
          throw refuse(
            503,
            ["provider_unavailable", r.error.code],
            "The provider could not be reached.",
          );
        return this.db.transaction((tx) => {
          const id = uuidv7();
          tx.prepare(
            `INSERT INTO sender_identity_check (id, identity_id, verified, dkim_verified, provider, checked_by, checked_at)
           VALUES (?,?,?,?,?,?,?)`,
          ).run(
            id,
            identity.id,
            r.value.verified ? 1 : 0,
            r.value.dkimVerified ? 1 : 0,
            this.deps.provider.name,
            actor.userId,
            nowOf(actor).toISOString(),
          );
          auditChange(
            tx,
            actor,
            "sender_identity.verify",
            { type: "sender_identity", id: identity.id },
            {
              verified: r.value.verified,
              dkim_verified: r.value.dkimVerified,
            },
          );
          return activeIdentity(tx)!;
        });
      },
    );
  }

  listPolicies(actor: CatalogueActor): PolicyView[] {
    return audited(this.db, actor, "email_policy.list", "email_compliance_policy", null, () => {
      requirePermission(actor, "campaigns.read");
      return (
        this.db.raw
          .prepare("SELECT * FROM email_compliance_policy ORDER BY version_no DESC")
          .all() as unknown as PolicyRow[]
      ).map(policyView);
    });
  }

  proposePolicy(actor: CatalogueActor, raw: unknown): PolicyView {
    return audited(this.db, actor, "email_policy.propose", "email_compliance_policy", null, () => {
      requirePermission(actor, "email.settings.manage");
      const input = parseOrThrow(ProposePolicySchema, raw);
      guardFreeText({ rationale: input.rationale, rules: input.rules });
      return this.db.transaction((tx) => {
        const next =
          ((
            tx.prepare("SELECT MAX(version_no) v FROM email_compliance_policy").get() as {
              v: number;
            }
          ).v ?? 0) + 1;
        const id = uuidv7();
        tx.prepare(
          `INSERT INTO email_compliance_policy (id, version_no, covered_jurisdictions_json, rules_json, rationale, status,
             proposed_by, proposed_at) VALUES (?,?,?,?,?, 'proposed', ?,?)`,
        ).run(
          id,
          next,
          JSON.stringify([...new Set(input.coveredJurisdictions)].sort()),
          JSON.stringify(input.rules),
          input.rationale,
          actor.userId,
          nowOf(actor).toISOString(),
        );
        auditChange(
          tx,
          actor,
          "email_policy.propose",
          { type: "email_compliance_policy", id },
          { version_no: next },
        );
        return policyView(
          tx
            .prepare("SELECT * FROM email_compliance_policy WHERE id = ?")
            .get(id) as unknown as PolicyRow,
        );
      });
    });
  }

  approvePolicy(actor: CatalogueActor, id: string): PolicyView {
    return audited(this.db, actor, "email_policy.approve", "email_compliance_policy", id, () => {
      requirePermission(actor, "email.settings.approve");
      return this.db.transaction((tx) => {
        const row = tx.prepare("SELECT * FROM email_compliance_policy WHERE id = ?").get(id) as
          PolicyRow | undefined;
        if (!row) throw notFound("unknown_policy", "policy version");
        if (row.status === "approved")
          throw refuse(409, ["already_approved"], "That version is already approved.");
        if (row.proposed_by === actor.userId) {
          throw refuse(
            403,
            ["own_proposal"],
            "A policy is approved by someone other than the person who proposed it.",
          );
        }
        tx.prepare(
          "UPDATE email_compliance_policy SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ?",
        ).run(actor.userId, nowOf(actor).toISOString(), id);
        auditChange(
          tx,
          actor,
          "email_policy.approve",
          { type: "email_compliance_policy", id },
          {
            version_no: row.version_no,
            status: "approved",
          },
        );
        return policyView(
          tx
            .prepare("SELECT * FROM email_compliance_policy WHERE id = ?")
            .get(id) as unknown as PolicyRow,
        );
      });
    });
  }
}
