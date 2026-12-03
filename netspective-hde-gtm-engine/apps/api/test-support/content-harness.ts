import type { FakeRule } from "@gtm/providers";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../src/config/index.js";
import { FakeEmail, type EmailProvider } from "@gtm/providers";
import { buildCampaignsStack } from "../src/campaigns-stack.js";
import { buildContentStack } from "../src/content-stack.js";
import { applyOptOut } from "../src/modules/contacts/index.js";
import { JobService } from "../src/modules/jobs/index.js";
import { HandlerRegistry } from "../src/worker/registry.js";
import { registerCampaignHandlers } from "../src/worker/campaign-handlers.js";
import { Worker } from "../src/worker/bootstrap.js";
import { buildOffersHarness, type OffersHarnessOptions } from "./offers-harness.js";
import { CONTENT_FIXTURES, contentSeed } from "./content-seed.js";

export { CONTENT_FIXTURES } from "./content-seed.js";

// A content and campaigns stack on top of the offers harness (feature 009 tests, task T019): the real
// services, a fake clock, the fake model, the fake email provider and actors for each role. Organisations,
// contacts and claims come from tests/fixtures/content. Synthetic data only.

export const APPROVER_2 = { userId: "approver-2", role: "campaign_approver" } as const;
export const READER = { userId: "exec-1", role: "read_only_executive" } as const;

export interface ContentHarnessOptions extends OffersHarnessOptions {
  contentAi?: boolean;
  contentCapMicros?: number;
  /** Sending switched on (default true in tests: the fake provider is the only sender). */
  sendingOn?: boolean;
  maxRecipients?: number;
  /** Replaces the fake email provider (for instance the SES adapter over a recorded fetch). */
  emailProvider?: EmailProvider;
}

export function buildContentHarness(options: ContentHarnessOptions = {}) {
  const llmRules: FakeRule[] = options.llmRules ?? [];
  const h = buildOffersHarness({ start: "2026-12-03T10:00:00.000Z", ...options, llmRules });
  const { db, now } = h;
  const base = loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: "postgres://gtm:x@localhost:5432/gtm",
  });
  const config = { ...base, catalogue: { ...base.catalogue, businessTimeZone: "UTC" } };
  const stack = buildContentStack({
    db,
    config,
    gateway: h.gateway,
    ai: options.contentAi ?? true,
    ...(options.contentCapMicros !== undefined ? { capMicros: options.contentCapMicros } : {}),
  });

  const email = new FakeEmail(now);
  const jobs = new JobService(db, { now, random: () => 0.5 });
  const sending = { on: options.sendingOn ?? true };
  const campaignConfig = {
    ...config,
    content: {
      ...config.content,
      maxRecipients: options.maxRecipients ?? config.content.maxRecipients,
    },
    email: { ...config.email, rate: { perSecond: 100, perHour: 1000, perDomainPerHour: 100 } },
  };
  const campaignsStack = buildCampaignsStack({
    db,
    config: campaignConfig,
    content: stack,
    jobs,
    consent: h.consent,
    provider: options.emailProvider ?? email,
    sendingOn: () => sending.on,
    now,
  });
  const registry = new HandlerRegistry();
  registerCampaignHandlers(registry, { send: campaignsStack.send });
  const silent = { warn: () => undefined, error: () => undefined, info: () => undefined } as never;
  const worker = new Worker({ service: jobs, registry, logger: silent });
  /** Release queued messages and run every due send job. */
  const runSends = async () => {
    campaignsStack.send.release();
    return worker.runOnce();
  };

  const seed = contentSeed(db, now);
  const { signal, link, seedOrg, cluster } = seed;
  const validatedHypothesis = seed.hypothesis;

  const operator = () => h.actor("operator");
  const lead = () => h.actor("lead");
  const approver = () => h.actor("marketing");
  const approver2 = () => h.actor(APPROVER_2);
  const reader = () => h.actor(READER);
  const admin = () => h.actor("admin");
  const ai = () => ({ ...h.actor("admin"), actorType: "ai" as const });
  const system = () => ({ ...h.actor("admin"), actorType: "system" as const });

  const outboxOf = (type: string) => h.outbox(type);
  const auditOf = (action: string) => h.audit(action);

  /** An opportunity for Offer 1 / ICP1 on a validated hypothesis at Northvale (the common starting point). */
  const opportunity = (over: Record<string, unknown> = {}) => {
    const org = CONTENT_FIXTURES.orgs.find((o) => o.key === "northvale")!;
    if (!db.raw.prepare("SELECT 1 FROM account WHERE id = ?").get(org.id)) seedOrg("northvale");
    const hyp = validatedHypothesis(org.id);
    return stack.opportunities.create(operator(), {
      icpKey: "icp1",
      personaKey: "integration_lead",
      offerId: "offer-1",
      substantivePoint: "Sender onboarding often slows at the rejection review step.",
      sources: [{ kind: "hypothesis", refId: hyp.id, role: "supporting" }],
      ...over,
    });
  };

  /** The fixture claims, inserted once; returns their ids by key. */
  let claimIds: Record<string, string> | null = null;
  const claims = (): Record<string, string> => {
    if (claimIds) return claimIds;
    claimIds = {};
    for (const c of CONTENT_FIXTURES.claims) {
      const id = h.insertApprovedClaim(c.text, {
        ...(c.class === "customer_identity"
          ? { effectiveClass: "customer_identity" as const }
          : {}),
        ...(c.evidence === "expired" ? { expiresAt: "2026-01-01T00:00:00.000Z" } : {}),
      });
      if (c.status === "withdrawn") {
        db.raw.prepare("UPDATE claim SET status = 'withdrawn' WHERE id = ?").run(id);
      }
      claimIds[c.key] = id;
    }
    return claimIds;
  };
  const MODEL_OUTPUTS = (
    JSON.parse(
      readFileSync(
        join(import.meta.dirname, "../../../tests/fixtures/content/model-outputs.json"),
        "utf8",
      ),
    ) as { outputs: Record<string, unknown> }
  ).outputs;
  /** Script the fake model to answer every synthesis call with one fixture output. */
  const scriptModel = (key: string, subs: { opportunityId?: string; evidenceId?: string } = {}) => {
    const ids = claims();
    const text = JSON.stringify(MODEL_OUTPUTS[key])
      .replaceAll("$OPP", subs.opportunityId ?? "op")
      .replaceAll("$EV", subs.evidenceId ?? "ev")
      .replace(/\$CLAIM:([a-z-]+)/g, (_m, k: string) => ids[k] ?? "claim-missing");
    llmRules.length = 0;
    llmRules.push({
      task: "synthesis",
      whenTextIncludes: [""],
      repeat: true,
      respond: JSON.parse(text),
    });
  };

  /** A sender identity, verified through the fake provider unless told otherwise. */
  const identity = async (verified = true) => {
    campaignsStack.settings.saveIdentity(h.actor("admin"), {
      fromName: "Netspective",
      sendingSubdomain: "mail.netspective.example",
      replyTo: "replies@netspective.example",
      postalAddress: "1 Example Street, Example City, EX 00000",
    });
    email.setDomain("mail.netspective.example", { verified, dkimVerified: verified });
    // With another provider (the SES adapter), its own checkDomain answers.
    return campaignsStack.settings.verify(h.actor("admin"));
  };

  /** The fixture contacts of an organisation (or all), each in the state the fixture names. */
  const contactIds: Record<string, { id: string; emailHash: string; accountId: string }> = {};
  const seedContacts = (orgKey?: string) => {
    db.raw
      .prepare(
        "INSERT OR IGNORE INTO config_list (list, value, label) VALUES ('personal_domain','mail.example','mail.example')",
      )
      .run();
    for (const c of CONTENT_FIXTURES.contacts.filter((x) => !orgKey || x.org === orgKey)) {
      if (contactIds[c.key]) continue;
      const org = seedOrg(c.org);
      let made: { id: string; emailHash: string };
      if (c.state === "personal_email") {
        const id = `ct-${c.key}`;
        const at = now().toISOString();
        const hash = h.contacts.emailHash(c.email);
        db.raw
          .prepare(
            "INSERT INTO contact (id, business_email, email_hash, created_at, updated_at) VALUES (?,?,?,?,?)",
          )
          .run(id, c.email, hash, at, at);
        db.raw
          .prepare(
            "INSERT INTO contact_source (id, contact_id, source, basis, documented_origin, recorded_at) VALUES (?,?,?,?,?,?)",
          )
          .run(`src-${id}`, id, "manual_import", "b2b_legitimate_interest", "synthetic", at);
        db.raw
          .prepare(
            "INSERT INTO account_contact_relationship (id, account_id, contact_id, title_stated, started_at) VALUES (?,?,?,?,?)",
          )
          .run(`acr-${id}`, org.id, id, c.role, at);
        made = { id, emailHash: hash };
      } else {
        made = h.contact(org.id, c.email, {
          role: c.role,
          ...(c.buyerRole ? { buyerRole: c.buyerRole } : {}),
        });
      }
      const opt = (kind: "unsubscribe" | "hard_bounce" | "complaint") =>
        db.transaction((tx) =>
          applyOptOut(
            tx,
            {
              contactId: made.id,
              emailHash: made.emailHash,
              kind,
              source: kind === "unsubscribe" ? "link" : "provider_event",
            },
            now,
          ),
        );
      if (c.state === "unsubscribed") opt("unsubscribe");
      if (c.state === "hard_bounce") opt("hard_bounce");
      if (c.state === "complaint") opt("complaint");
      if (c.state === "suppressed") {
        h.suppression.add(h.actor("admin"), {
          scope: "contact",
          contactId: made.id,
          reason: "Asked not to be contacted",
        });
      }
      if (c.state === "refused") h.consent.set(made.id, "not_given");
      if (c.state === "consented") h.consent.set(made.id, "given");
      if (c.state === "erased") {
        db.raw
          .prepare("UPDATE contact SET erased_at = ? WHERE id = ?")
          .run(now().toISOString(), made.id);
      }
      contactIds[c.key] = { ...made, accountId: org.id };
    }
    return contactIds;
  };

  /** A routing recommendation for the contact (feature 006), the "why this offer" of the reason. */
  const recommend = (accountId: string, contactId: string) =>
    h.recommendations.recommend(h.actor("operator"), { accountId, contactId });

  /** An approved content version for Offer 1 (opportunity, asset, review by the approver). */
  const approvedContent = (personal: { persona?: unknown[]; account?: unknown[] } = {}) => {
    const ids = claims();
    const op = opportunity();
    const asset = stack.assets.create(h.actor("operator"), op.id, {
      title: "A practical note on sender onboarding",
      parts: {
        core: [
          {
            id: "c1",
            kind: "substantive",
            text: "Rejection review is where sender onboarding slows.",
          },
          {
            id: "c2",
            kind: "fact",
            text: "Sender onboarding often stalls at the rejection review step.",
            claimId: ids["onboarding-review"],
          },
          {
            id: "c9",
            kind: "cta",
            text: "Would a 45-minute working session on sender readiness help?",
          },
        ],
        persona: personal.persona ?? [
          {
            id: "p1",
            kind: "framing",
            text: "Integration leads often own the rejection review.",
            inputs: [{ kind: "role", ref: "integration_lead" }],
          },
        ],
        account: personal.account ?? [],
      },
    });
    const v = asset.versions[0]!;
    stack.assets.review(h.actor("marketing"), v.id, { decision: "approved" });
    return { opportunityId: op.id, assetId: asset.id, versionNo: 1 };
  };

  /** A draft campaign for Offer 1 / ICP1 on approved content, created by the operator. */
  const campaign = (content = approvedContent()) =>
    campaignsStack.campaigns.create(h.actor("operator"), {
      name: "Offer 1 first wave",
      icpKey: "icp1",
      offerId: "offer-1",
      assetId: content.assetId,
      contentVersionNo: content.versionNo,
    });

  return {
    ...h,
    ...campaignsStack,
    campaignsStack,
    email,
    jobs,
    sending,
    runSends,
    identity,
    seedContacts,
    contactIds,
    recommend,
    approvedContent,
    campaign,
    llmRules,
    claims,
    scriptModel,
    ...stack,
    stack,
    config,
    signal,
    link,
    seedOrg,
    validatedHypothesis,
    cluster,
    opportunity,
    operator,
    lead,
    approver,
    approver2,
    reader,
    admin,
    ai,
    system,
    outboxOf,
    auditOf,
    FIXTURES: CONTENT_FIXTURES,
  };
}

export type ContentHarness = ReturnType<typeof buildContentHarness>;
