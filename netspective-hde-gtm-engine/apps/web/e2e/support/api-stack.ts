import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startDevIdp } from "./dev-idp.js";
import { buildIdentityFixture } from "../../../api/test-support/identity-fixture.js";
import { seedCampaign } from "../../../api/test-support/content-http-flow.js";
import { IcpService } from "../../../api/src/modules/icp/index.js";
import { intentSeed } from "../../../api/test-support/intent-http-flow.js";

// The API for the browser test (feature 006, task T071): the same in-memory API the integration tests use,
// with the fake providers, a synthetic register file, one approved notice version and the synthetic
// organisation northvale-hie with its recorded evidence. It listens on a port and writes operator and service
// lead tokens to e2e/.runtime so the tests can take the steps an operator's screens would.
// Synthetic data only.

const PORT = Number(process.env["E2E_API_PORT"] ?? 3999);

// DEV_IDP_PORT turns on the local sign-in provider for running the app by hand (see dev-idp.ts).
const devIdpPort = process.env["DEV_IDP_PORT"] ? Number(process.env["DEV_IDP_PORT"]) : null;
const fx = await buildIdentityFixture(
  devIdpPort ? { issuer: `http://127.0.0.1:${devIdpPort}` } : {},
);
// Real time, so the form's minimum time to submit and the link's expiry behave as they do in use.
Object.defineProperty(fx.clock, "now", { get: () => new Date(), configurable: true });

const approver = (id: string) => ({
  userId: id,
  actorType: "human" as const,
  correlationId: null,
  permissions: ["notices.manage" as const, "notices.approve" as const],
});
const notice = fx.engagement.notices.create(approver("e2e-author"), {
  noticeText:
    "We use your details to send the register and, only if you agree, to contact you about it.",
  consentText: "I agree to be contacted about this topic.",
});
fx.engagement.notices.approve(approver("e2e-approver"), notice.id);

const at = new Date().toISOString();
fx.db.raw
  .prepare(
    "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES ('acc-northvale','Northvale Health Information Exchange','northvale health information exchange',?,?)",
  )
  .run(at, at);
fx.db.raw
  .prepare(
    "INSERT INTO account_classification (id, account_id, org_type, recorded_at) VALUES ('cl-n','acc-northvale','health_information_exchange',?)",
  )
  .run(at);
fx.db.raw
  .prepare(
    "INSERT INTO account_domain (id, account_id, domain, created_at) VALUES ('d-n','acc-northvale','northvale-hie.example',?)",
  )
  .run(at);
fx.db.raw
  .prepare(
    "INSERT INTO evidence_reference (id, account_id, topic, what, where_ref, observed_at, recorded_at, status) VALUES ('ev-n','acc-northvale','sender_onboarding_friction','Repeated sender onboarding delays.','https://evidence.example/northvale',?,?,'observed')",
  )
  .run(at, at);

const operator = await fx.makeUser("operator@example.org", ["gtm_operator"]);
const dir = join(import.meta.dirname, "..", ".runtime");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "operator-token.txt"), operator.token);
// Feature 007: the service lead approves a workshop's buyer output. The calendar and PDF are the fakes.
const lead = await fx.makeUser("lead@example.org", ["sales_service_lead"]);
writeFileSync(join(dir, "lead-token.txt"), lead.token);

// Feature 009 (task T080): a draft campaign for Northvale on approved content with one recommended,
// eligible recipient; an approver token; and a send loop over the fake email provider (nothing leaves).
fx.db.raw.prepare("UPDATE account SET country = 'US' WHERE id = 'acc-northvale'").run();
fx.db.transaction((tx) =>
  new IcpService(fx.db).assess(tx, "acc-northvale", {
    actorId: "system",
    actorType: "system",
    correlationId: "e2e",
    now: () => new Date(),
  }),
);
const { campaign } = await seedCampaign(fx);
const campaignApprover = await fx.makeUser("approver@example.org", ["campaign_approver"]);
writeFileSync(join(dir, "approver-token.txt"), campaignApprover.token);
writeFileSync(join(dir, "content.json"), JSON.stringify({ campaignId: campaign.id }));
setInterval(() => {
  void (async () => {
    fx.campaigns.send.release();
    for (
      let job = fx.jobs.claimNext(["email.send"]);
      job;
      job = fx.jobs.claimNext(["email.send"])
    ) {
      await fx.campaigns.send.send((job.payload as { messageId: string }).messageId);
      fx.jobs.complete(job.id);
    }
  })();
}, 500);

// Feature 010 (task T058): a fake inbound source signed with the fixture's synthetic secret, and a loop that
// processes received deliveries (nothing calls AWS or a real mailbox).
fx.db.raw
  .prepare(
    `INSERT INTO webhook_source (id, key, source_type, verification_mode, secret_ref, window_seconds, max_body_bytes,
       enabled, created_by, created_at, updated_at)
     VALUES ('src-fake-inbound', 'fake-inbound', 'generic_inbound', 'hmac_sha256', 'WEBHOOK_SECRET_FAKE_INBOUND', 300,
       65536, 1, 'e2e', ?, ?)`,
  )
  .run(at, at);
setInterval(() => {
  for (
    let job = fx.jobs.claimNext(["webhooks.process"]);
    job;
    job = fx.jobs.claimNext(["webhooks.process"])
  ) {
    fx.replies.processor.process((job.payload as { eventId: string }).eventId);
    fx.jobs.complete(job.id);
  }
}, 500);

// Feature 013 (task T020): the other synthetic organisations of docs/context/04-acceptance-scenarios.md through
// the real services (ICP fit, a contact, a hypothesis where the scenario has one), and one user per role the
// browser tests sign in as. Northvale was seeded above for Scenario C, so it is not seeded again.
const seed = intentSeed(fx);
seed.org("riverbend");
seed.org("summitcare");
seed.org("helixbio");
// lakeshore-hie: conflicting public evidence (one observed, one contradictory), so the badge shows both.
fx.db.raw
  .prepare(
    "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES ('acc-lakeshore','Lakeshore HIE','lakeshore hie',?,?)",
  )
  .run(at, at);
fx.db.raw
  .prepare(
    "INSERT INTO account_classification (id, account_id, org_type, recorded_at) VALUES ('cl-l','acc-lakeshore','health_information_exchange',?)",
  )
  .run(at);
fx.db.raw
  .prepare(
    "INSERT INTO account_domain (id, account_id, domain, created_at) VALUES ('d-l','acc-lakeshore','lakeshore-hie.example',?)",
  )
  .run(at);
for (const [id, status] of [
  ["ev-l1", "observed"],
  ["ev-l2", "contradictory"],
] as const)
  fx.db.raw
    .prepare(
      "INSERT INTO evidence_reference (id, account_id, topic, what, where_ref, observed_at, recorded_at, status) VALUES (?,'acc-lakeshore','sender_onboarding_friction','Public statements disagree.','https://evidence.example/lakeshore',?,?,?)",
    )
    .run(id, at, at, status);

const executive = await fx.makeUser("executive@example.org", ["read_only_executive"]);
const administrator = await fx.makeUser("admin@example.org", ["administrator"]);
const norole = await fx.makeUser("norole@example.org", []);
const analyst = await fx.makeUser("analyst@example.org", ["research_analyst"]);
writeFileSync(
  join(dir, "tokens.json"),
  JSON.stringify({
    operator: operator.token,
    lead: lead.token,
    approver: campaignApprover.token,
    executive: executive.token,
    administrator: administrator.token,
    analyst: analyst.token,
    norole: norole.token,
  }),
);

if (devIdpPort) {
  const people = [
    ["GTM operator", operator],
    ["Sales service lead", lead],
    ["Campaign approver", campaignApprover],
    ["Read-only executive", executive],
    ["Administrator", administrator],
    ["Research analyst", analyst],
  ] as const;
  const emails = ["operator", "lead", "approver", "executive", "admin", "analyst"];
  startDevIdp(
    fx.issuer,
    people.map(([label, u], i) => ({ label, email: `${emails[i]}@example.org`, sub: u.sub })),
    devIdpPort,
  );
  console.log(`dev sign-in provider on ${devIdpPort}`);
}

await fx.app.listen({ port: PORT, host: "127.0.0.1" });
console.log(`e2e API listening on ${PORT}`);
