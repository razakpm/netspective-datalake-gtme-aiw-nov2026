import { FOUNDATION_ROLE_PERMISSIONS, type RoleKey } from "@gtm/domain";
import type { CatalogueActor } from "../src/platform/catalogue.js";
import { contentSeed } from "./content-seed.js";
import type { IdentityFixture } from "./identity-fixture.js";

// Feature 009 setup on the HTTP identity fixture, through the real services (audit coverage, RBAC tests).
// Synthetic data only.

let seq = 0;
export const actorAs = (
  f: IdentityFixture,
  role: RoleKey,
  userId = `${role}-seed`,
): CatalogueActor => ({
  userId,
  actorType: "human",
  correlationId: "seed",
  permissions: FOUNDATION_ROLE_PERMISSIONS[role],
  now: () => f.clock.now,
});

export const CLAIM_TEXT = "Sender onboarding often stalls at the rejection review step.";
export function seedClaim(f: IdentityFixture, text = CLAIM_TEXT): string {
  const id = `claim-flow-${++seq}`;
  const at = f.clock.now.toISOString();
  f.db.raw
    .prepare(
      "INSERT INTO claim (id, text, declared_class, effective_class, status, drafted_by, drafted_at, version_no) VALUES (?,?,NULL,'general','approved','someone-else',?,1)",
    )
    .run(id, text, at);
  f.db.raw
    .prepare(
      "INSERT INTO claim_evidence (id, claim_id, kind, reference, owner, added_by, added_at, expires_at) VALUES (?,?,'document','doc-1','owner','someone-else',?,?)",
    )
    .run(`ev-${id}`, id, at, new Date(f.clock.now.getTime() + 300 * 86_400_000).toISOString());
  return id;
}

export function seedOpportunity(f: IdentityFixture) {
  const s = contentSeed(f.db, () => f.clock.now);
  const org = s.seedOrg("northvale");
  const hyp = s.hypothesis(org.id);
  return f.content.opportunities.create(actorAs(f, "gtm_operator"), {
    icpKey: "icp1",
    personaKey: "integration_lead",
    offerId: "offer-1",
    substantivePoint: "Sender onboarding often slows at the rejection review step.",
    sources: [{ kind: "hypothesis", refId: hyp.id, role: "supporting" }],
  });
}

export const partsWith = (claimId: string) => ({
  core: [
    { id: "c1", kind: "substantive", text: "Rejection review is where onboarding slows." },
    { id: "c2", kind: "fact", text: CLAIM_TEXT, claimId },
    { id: "c9", kind: "cta", text: "Would a working session on sender readiness help?" },
  ],
  persona: [],
  account: [],
});

export function seedAsset(f: IdentityFixture) {
  const op = seedOpportunity(f);
  const claimId = seedClaim(f);
  const asset = f.content.assets.create(actorAs(f, "gtm_operator"), op.id, {
    parts: partsWith(claimId),
  });
  return { op, claimId, asset };
}

export async function seedIdentity(f: IdentityFixture) {
  const lead = actorAs(f, "sales_service_lead");
  f.campaigns.settings.saveIdentity(lead, {
    fromName: "Netspective",
    sendingSubdomain: "mail.netspective.example",
    replyTo: "replies@netspective.example",
    postalAddress: "1 Example Street, Example City, EX 00000",
  });
  f.email.setDomain("mail.netspective.example", { verified: true, dkimVerified: true });
  await f.campaigns.settings.verify(lead);
}

/** A draft campaign on approved content with one eligible, recommended recipient. */
export async function seedCampaign(f: IdentityFixture, withRecipient = true) {
  if (!f.campaigns.settings) throw new Error("no campaigns stack");
  if (!f.db.raw.prepare("SELECT 1 FROM sender_identity").get()) await seedIdentity(f);
  const { asset } = seedAsset(f);
  f.content.assets.review(actorAs(f, "campaign_approver"), asset.versions[0]!.id, {
    decision: "approved",
  });
  const campaign = f.campaigns.campaigns.create(actorAs(f, "gtm_operator"), {
    name: "Offer 1 first wave",
    icpKey: "icp1",
    offerId: "offer-1",
    assetId: asset.id,
    contentVersionNo: 1,
  });
  if (!withRecipient) return { campaign, contactId: null as string | null };
  const email = `person${++seq}@northvale-hie.example`;
  const r = f.db.transaction((tx) =>
    f.routing.contacts.findOrCreateByBusinessEmail(
      tx,
      {
        email,
        role: "Integration Lead",
        accountId: "acc-northvale",
        source: "first_party_form",
        basis: "b2b_legitimate_interest",
        documentedOrigin: "synthetic",
      },
      { actorId: "system", actorType: "system", correlationId: "c", now: () => f.clock.now },
    ),
  );
  if (!r.ok) throw new Error(r.code);
  f.db.raw
    .prepare(
      "UPDATE account_contact_relationship SET role_inferred = 'integration_lead' WHERE contact_id = ?",
    )
    .run(r.contactId);
  await f.routing.recommendations.recommend(actorAs(f, "administrator"), {
    accountId: "acc-northvale",
    contactId: r.contactId,
  });
  const view = f.campaigns.campaigns.addRecipients(actorAs(f, "gtm_operator"), campaign.id, {
    lockNo: campaign.lockNo,
    contacts: [{ contactId: r.contactId, accountId: "acc-northvale" }],
  });
  return { campaign: view, contactId: r.contactId };
}

export async function seedApproved(f: IdentityFixture) {
  const r = await seedCampaign(f);
  f.campaigns.campaigns.submit(actorAs(f, "gtm_operator"), r.campaign.id);
  f.campaigns.campaigns.decide(actorAs(f, "campaign_approver", "approver-seed-2"), r.campaign.id, {
    decision: "approve",
  });
  return r;
}
