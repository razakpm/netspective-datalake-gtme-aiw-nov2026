import { migrate, seedReference, SqliteDatabase } from "@gtm/db";
import type { RoleKey } from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { createAuthz } from "../src/http/authz.js";
import {
  createPhiGuardSink,
  QuarantineService,
  registerAuditRoutes,
  registerQuarantineRoutes,
} from "../src/modules/audit/index.js";
import { JobService, registerJobRoutes } from "../src/modules/jobs/index.js";
import { AccountService, registerAccountRoutes } from "../src/modules/accounts/index.js";
import {
  registerSignalRoutes,
  ReviewService,
  SignalService,
  SourceService,
} from "../src/modules/signals/index.js";
import { PhiNotifier } from "../src/platform/events/phi-notifier.js";
import { registerIdentityRoutes } from "../src/modules/identity/index.js";
import { IdentityService, OidcVerifier } from "../src/modules/identity/index.js";
import { buildTestServer, type TestServer } from "../test/helpers.js";
import { loadConfig } from "../src/config/index.js";
import { FakeLLM, FakeResearchSource } from "@gtm/providers";
import { registerHypothesisRoutes } from "../src/modules/hypotheses/index.js";
import { registerResearchRoutes } from "../src/modules/research/index.js";
import { buildCatalogueStack, type CatalogueStack } from "../src/catalogue-stack.js";
import { registerCapabilityRoutes } from "../src/modules/capabilities/index.js";
import { registerClaimRoutes } from "../src/modules/claims/index.js";
import { registerOfferRoutes, registerRecommendationRoutes } from "../src/modules/offers/index.js";
import { buildRoutingStack, type RoutingStack } from "../src/routing-stack.js";
import { buildEngagementStack, type EngagementStack } from "../src/engagement-stack.js";
import { registerEngagementRoutes, registerPublicRoutes } from "../src/modules/engagement/index.js";
import { FakeCalendar, FakeFileStorage, type FakeRule } from "@gtm/providers";
import { LlmGateway } from "../src/modules/providers/index.js";
import { buildResearchStack, type ResearchStack } from "../src/research-stack.js";
import { registerWorkshopRoutes } from "../src/modules/workshops/index.js";
import { buildWorkshopsStack, type WorkshopsStack } from "../src/workshops-stack.js";
import { buildQualificationStack, type QualificationStack } from "../src/qualification-stack.js";
import { registerQualificationRoutes } from "../src/modules/qualification/index.js";
import { buildContentStack, type ContentStack } from "../src/content-stack.js";
import { registerContentRoutes } from "../src/modules/content/index.js";
import { buildCampaignsStack, type CampaignsStack } from "../src/campaigns-stack.js";
import { registerCampaignRoutes } from "../src/modules/campaigns/index.js";
import {
  ConsentLookup,
  registerDraftRoutes,
  registerHistoryRoutes,
  registerReplyRoutes,
  registerWebhookRoutes,
} from "../src/modules/engagement/index.js";
import { buildRepliesStack, type RepliesStack } from "../src/replies-stack.js";
import { buildIntentStack, type IntentStack } from "../src/intent-stack.js";
import { registerIntentRoutes } from "../src/modules/intent/index.js";
import { ContactConflictResolver, registerContactRoutes } from "../src/modules/contacts/index.js";
import { accountViewHooks, registerIcpRoutes } from "../src/modules/icp/index.js";
import { buildPipelineStack, type PipelineStack } from "../src/pipeline-stack.js";
import { registerPipelineRoutes } from "../src/modules/opportunities/index.js";
import { registerAnalyticsRoutes } from "../src/modules/analytics/index.js";
import { FakeCertificates } from "@gtm/providers";
import { FakeEmail } from "@gtm/providers";
import { registerOpportunityRoutes } from "../src/modules/opportunities/index.js";
import { loadPages, loadScenario } from "./research-harness.js";
import { FakeIssuer } from "./fake-oidc/issuer.js";

// A running API with the identity routes, an in-memory SQLite database, seeded reference data and a
// fake OIDC issuer (ADR-015). Used by the US1 contract and integration tests.

export const ISSUER = "http://fake-idp.example.org";
export const AUDIENCE = "gtm-engine";

export const QUARANTINE_KEY = "quarantine-test-key-0123456789abcdef-not-real";

export interface FixtureOptions {
  /** Local demo only: the issuer URL tokens carry (default is the fake host used by the tests). */
  issuer?: string;
  /** Feature 010: switch the Reply Agent off (it is on in the fixture by default). */
  replyAi?: boolean;
  /** Feature 011: switch the GTM Reasoning Agent on (off by default, as in production). */
  intentAi?: boolean;
  /** Entry points that hold content for review instead of rejecting it. */
  quarantineEntryPoints?: string[];
  /** Fake-model scenario for the research stack (default northvale). */
  researchScenario?: string;
  /** Sites allowed to call the public forms from a browser (default none). */
  publicOrigins?: string[];
  /** Overrides the per-minute limit on public POSTs. */
  postLimitPerMinute?: number;
}

export interface IdentityFixture extends TestServer {
  db: SqliteDatabase;
  issuer: FakeIssuer;
  service: IdentityService;
  quarantine: QuarantineService;
  notifier: PhiNotifier;
  jobs: JobService;
  accounts: AccountService;
  signals: SignalService;
  signalReviews: ReviewService;
  signalSources: SourceService;
  research: ResearchStack;
  catalogue: CatalogueStack;
  routing: RoutingStack;
  engagement: EngagementStack;
  workshops: WorkshopsStack;
  qualification: QualificationStack;
  content: ContentStack;
  campaigns: CampaignsStack;
  /** The fake email provider every test sends through. */
  email: FakeEmail;
  replies: RepliesStack;
  /** Feature 011: the intent stack (assistant off unless `intentAi`; scripted through `workshopRules`). */
  intent: IntentStack;
  /** Feature 012: the pipeline, experiments and analytics stack (grows by story). */
  pipeline: PipelineStack;
  certificates: FakeCertificates;
  calendar: FakeCalendar;
  /** Push scripted answers for the workshop model calls here. */
  workshopRules: FakeRule[];
  /** The fake file store holding the synthetic register under the configured key. */
  files: FakeFileStorage;
  fakeLlm: FakeLLM;
  fakeSource: FakeResearchSource;
  /** Insert an active user directly (bypassing the API) and return a bearer token for them. */
  makeUser(
    email: string,
    roles?: RoleKey[],
    status?: "active" | "invited" | "deactivated",
  ): Promise<{ id: string; sub: string; token: string }>;
  /** Mint a token for any identity, whether or not a user row exists. */
  tokenFor(sub: string, email: string, options?: { expiresInSeconds?: number }): Promise<string>;
  clock: { now: Date };
  /** Set `available = false` to simulate an identity provider outage (key fetch fails). */
  idp: { available: boolean };
  /** Every route registered on the server, from the Fastify registry (used by the audit-coverage test). */
  routes: { method: string; url: string }[];
}

export async function buildIdentityFixture(options: FixtureOptions = {}): Promise<IdentityFixture> {
  const db = new SqliteDatabase();
  migrate(db);
  db.transaction((tx) => seedReference(tx));
  const issuer = await FakeIssuer.create({ issuer: options.issuer ?? ISSUER, audience: AUDIENCE });
  const clock = { now: new Date() };
  const idp = { available: true };
  const routes: { method: string; url: string }[] = [];
  const service = new IdentityService(db, () => clock.now);
  const verifier = new OidcVerifier({
    issuer: options.issuer ?? ISSUER,
    audience: AUDIENCE,
    fetchJwks: async () => {
      if (!idp.available) throw new Error("idp down");
      return issuer.jwks();
    },
  });
  const authz = createAuthz({
    verifier,
    resolve: (identity, correlationId) => service.resolvePrincipal(identity, correlationId),
    auditDenied: (event) => service.recordDenied(event),
  });
  const quarantine = new QuarantineService(db, QUARANTINE_KEY);
  const notifier = new PhiNotifier(60_000);
  const jobs = new JobService(db, { now: () => clock.now });
  const accounts = new AccountService(db, accountViewHooks(db));
  const signalSettings = { excerptMaxChars: 300, similarityThreshold: 0.85, retentionMonths: 36 };
  const signals = new SignalService(db, signalSettings);
  const signalReviews = new ReviewService(db);
  const signalSources = new SourceService(db, signalSettings.excerptMaxChars);
  const scenario = loadScenario(options.researchScenario ?? "northvale");
  const fakeLlm = new FakeLLM(scenario.rules, { obeyInjection: scenario.obeyInjection });
  const fakeSource = new FakeResearchSource(loadPages());
  const research = buildResearchStack({
    db,
    config: loadConfig({ NODE_ENV: "test", DATABASE_URL: "postgres://gtm:x@localhost:5432/gtm" }),
    jobs,
    signals,
    llm: fakeLlm,
    source: fakeSource,
    now: () => clock.now,
  });
  const catalogue = buildCatalogueStack({
    db,
    config: loadConfig({ NODE_ENV: "test", DATABASE_URL: "postgres://gtm:x@localhost:5432/gtm" }),
    now: () => clock.now,
  });
  const routing = buildRoutingStack({
    db,
    config: loadConfig({ NODE_ENV: "test", DATABASE_URL: "postgres://gtm:x@localhost:5432/gtm" }),
    catalogue,
    hypotheses: research.hypotheses,
    gateway: research.gateway,
  });
  const config = loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: "postgres://gtm:x@localhost:5432/gtm",
    // Synthetic shared secrets for the fake webhook sources (feature 010 scenarios); never real ones.
    WEBHOOK_SECRET_FAKE_EVENTS: "w".repeat(40),
    WEBHOOK_SECRET_FAKE_INBOUND: "w".repeat(40),
  });
  const files = new FakeFileStorage(config.routing.downloadSigningKey);
  await files.put(
    config.routing.registerFileKey,
    Buffer.from("synthetic register"),
    "application/pdf",
  );
  const engagement = buildEngagementStack({ db, config, routing, files });
  const calendar = new FakeCalendar();
  const workshopRules: FakeRule[] = [];
  const workshopGateway = new LlmGateway({
    db,
    provider: new FakeLLM(workshopRules),
    models: config.llm.models,
    rates: config.llm.rates,
    maxRetries: 0,
    now: () => clock.now,
  });
  const workshops = buildWorkshopsStack({
    db,
    config,
    catalogue,
    calendar,
    files,
    quarantine,
    notifier,
    gateway: workshopGateway,
    accountRemaining: research.accountRemaining,
    hypotheses: research.hypotheses,
    ai: true,
  });
  const qualification = buildQualificationStack({
    db,
    config,
    gateway: workshopGateway,
    accountRemaining: research.accountRemaining,
    ai: true,
  });
  const content = buildContentStack({
    db,
    config,
    gateway: workshopGateway,
    accountRemaining: research.accountRemaining,
    ai: true,
  });
  const email = new FakeEmail(() => clock.now);
  const campaigns = buildCampaignsStack({
    db,
    config,
    content,
    jobs,
    consent: new ConsentLookup(db),
    provider: email,
    sendingOn: () => true,
    now: () => clock.now,
  });
  const certificates = new FakeCertificates();
  const replies = buildRepliesStack({
    db,
    config,
    jobs,
    certificates,
    gateway: workshopGateway,
    signals,
    email,
    ai: options.replyAi ?? true,
    now: () => clock.now,
  });
  const intent = buildIntentStack({
    db,
    config,
    routing,
    capacity: catalogue.capacity,
    hypotheses: research.hypotheses,
    gateway: workshopGateway,
    notifier,
    ai: options.intentAi ?? false,
    now: () => clock.now,
  });
  const pipeline = buildPipelineStack({
    db,
    settings: config.pipeline,
    capacity: catalogue.capacity,
    now: () => clock.now,
  });
  const server = await buildTestServer({
    phiGuardSink: createPhiGuardSink(db, notifier),
    ...(options.quarantineEntryPoints
      ? {
          guardPolicy: { quarantineEntryPoints: options.quarantineEntryPoints as never },
          quarantine: { hold: (input) => db.transaction((tx) => quarantine.hold(tx, input)) },
        }
      : {}),
    routes: async (app) => {
      app.addHook("onRoute", (route) => {
        for (const method of [route.method].flat()) routes.push({ method, url: route.url });
      });
      registerIdentityRoutes(app, { db, service, authz });
      registerAuditRoutes(app, { db, authz });
      registerQuarantineRoutes(app, { db, service: quarantine, authz });
      registerJobRoutes(app, { service: jobs, authz });
      registerAccountRoutes(app, {
        db,
        service: accounts,
        authz,
        limits: { maxBytes: 5_242_880, maxRows: 5000 },
        conflicts: new ContactConflictResolver(db, () => clock.now),
      });
      registerResearchRoutes(app, {
        db,
        service: research.research,
        schedules: research.schedules,
        interpreter: research.interpreter,
        rules: research.rules,
        authz,
        now: () => clock.now,
      });
      registerHypothesisRoutes(app, {
        db,
        service: research.hypotheses,
        review: research.review,
        authz,
        now: () => clock.now,
      });
      registerClaimRoutes(app, {
        db,
        claims: catalogue.claims,
        review: catalogue.claimReview,
        authz,
        now: () => clock.now,
      });
      registerOfferRoutes(app, {
        db,
        offers: catalogue.offers,
        status: catalogue.offerStatus,
        limitations: catalogue.limitations,
        capacity: catalogue.capacity,
        bookings: catalogue.bookings,
        scores: catalogue.scores,
        paidTypes: catalogue.paidTypes,
        authz,
        now: () => clock.now,
      });
      await registerPublicRoutes(app, {
        requests: engagement.requests,
        delivery: engagement.delivery,
        formTokenKey: config.routing.formTokenKey,
        origins: options.publicOrigins ?? [],
        postLimitPerMinute: options.postLimitPerMinute ?? config.routing.postRateLimitPerMinute,
        getLimitPerMinute: config.routing.getRateLimitPerMinute,
        now: () => clock.now,
      });
      registerEngagementRoutes(app, {
        db,
        requests: engagement.requests,
        notices: engagement.notices,
        authz,
        now: () => clock.now,
      });
      registerWorkshopRoutes(app, {
        db,
        workshops: workshops.workshops,
        participants: workshops.participants,
        artifacts: workshops.artifacts,
        findings: workshops.findings,
        suggest: workshops.suggest,
        briefs: workshops.briefs,
        outputs: workshops.outputs,
        effort: workshops.effort,
        artifactMaxBytes: workshops.artifactMaxBytes,
        authz,
        now: () => clock.now,
      });
      registerQualificationRoutes(app, {
        db,
        qualifications: qualification.qualifications,
        evidence: qualification.evidence,
        facts: qualification.facts,
        reader: qualification.reader,
        outcomes: qualification.outcomes,
        scoping: qualification.scoping,
        rules: qualification.rules,
        assistant: qualification.assistant,
        authz,
        now: () => clock.now,
      });
      registerOpportunityRoutes(app, {
        db,
        scopeRequests: qualification.scopeRequests,
        authz,
        now: () => clock.now,
      });
      await registerWebhookRoutes(app, {
        db,
        ingress: replies.ingress,
        sources: replies.sources,
        authz,
        now: () => clock.now,
      });
      await registerCampaignRoutes(app, {
        db,
        campaigns: campaigns.campaigns,
        messages: campaigns.messages,
        send: campaigns.send,
        settings: campaigns.settings,
        unsubscribe: campaigns.unsubscribe,
        publicLimitPerMinute: options.postLimitPerMinute ?? 30,
        authz,
        now: () => clock.now,
      });
      registerContentRoutes(app, {
        db,
        opportunities: content.opportunities,
        assets: content.assets,
        assistant: content.assistant,
        authz,
        now: () => clock.now,
      });
      registerRecommendationRoutes(app, {
        db,
        recommendations: routing.recommendations,
        ruleSets: routing.ruleSets,
        waitlist: routing.waitlist,
        authz,
        now: () => clock.now,
      });
      registerCapabilityRoutes(app, {
        db,
        capabilities: catalogue.capabilities,
        authz,
        now: () => clock.now,
      });
      registerSignalRoutes(app, {
        db,
        signals,
        reviews: signalReviews,
        sources: signalSources,
        authz,
        now: () => clock.now,
      });
      registerAnalyticsRoutes(app, {
        db,
        experiments: pipeline.experiments,
        kpis: pipeline.kpis,
        reports: pipeline.reports,
        authz,
        now: () => clock.now,
      });
      registerPipelineRoutes(app, {
        db,
        pipeline: pipeline.pipeline,
        outcomes: pipeline.outcomes,
        crm: pipeline.crmSync,
        reader: pipeline.reader,
        authz,
        now: () => clock.now,
      });
      registerIcpRoutes(app, { db: db, authz, now: () => clock.now });
      registerContactRoutes(app, {
        db,
        authz,
        now: () => clock.now,
        hashKey: loadConfig({
          NODE_ENV: "test",
          DATABASE_URL: "postgres://gtm:x@localhost:5432/gtm",
        }).suppressionHashKey,
        limits: { maxBytes: 5_242_880, maxRows: 5000 },
      });
      registerIntentRoutes(app, {
        db,
        actions: intent.actions,
        requests: intent.requests,
        authz,
        now: () => clock.now,
      });
      // Last: its audit-coverage driver sends a campaign message, which must not affect earlier drivers.
      registerHistoryRoutes(app, {
        history: replies.history,
        authz,
        now: () => clock.now,
      });
      registerDraftRoutes(app, {
        db,
        drafts: replies.drafts,
        authz,
        now: () => clock.now,
      });
      await registerReplyRoutes(app, {
        db,
        replies: replies.replies,
        extracts: replies.extracts,
        authz,
        now: () => clock.now,
      });
    },
  });

  return {
    ...server,
    db,
    issuer,
    service,
    quarantine,
    notifier,
    jobs,
    accounts,
    signals,
    signalReviews,
    signalSources,
    research,
    catalogue,
    routing,
    engagement,
    workshops,
    qualification,
    content,
    campaigns,
    email,
    replies,
    intent,
    pipeline,
    certificates,
    calendar,
    workshopRules,
    files,
    fakeLlm,
    fakeSource,
    clock,
    idp,
    routes,
    tokenFor: (sub, email, options) =>
      issuer.mint({
        sub,
        email,
        ...(options?.expiresInSeconds !== undefined
          ? { expiresInSeconds: options.expiresInSeconds }
          : {}),
      }),
    async makeUser(email, roles = [], status = "active") {
      const id = uuidv7();
      const sub = `idp|${id}`;
      db.transaction((tx) => {
        tx.prepare(
          `INSERT INTO "user" (id, email, status, idp_subject, created_at) VALUES (?, ?, ?, ?, ?)`,
        ).run(id, email, status, status === "invited" ? null : sub, new Date().toISOString());
        for (const role of roles) {
          tx.prepare("INSERT INTO user_role (user_id, role_id, assigned_at) VALUES (?, ?, ?)").run(
            id,
            role,
            new Date().toISOString(),
          );
        }
      });
      return { id, sub, token: await issuer.mint({ sub, email }) };
    },
  };
}
