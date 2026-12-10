import { registerAiInvocationRoutes } from "./modules/providers/index.js";
import { registerHealthRoutes } from "./http/health.js";
import { migrate, seedReference, SqliteDatabase } from "@gtm/db";
import type { Logger } from "pino";
import type { AppConfig } from "./config/index.js";
import { createAuthz } from "./http/authz.js";
import { buildServer } from "./http/server.js";
import {
  createPhiGuardSink,
  QuarantineService,
  registerAuditRoutes,
  registerQuarantineRoutes,
} from "./modules/audit/index.js";
import {
  httpJwksFetcher,
  IdentityService,
  OidcVerifier,
  registerIdentityRoutes,
} from "./modules/identity/index.js";
import { AccountService, registerAccountRoutes } from "./modules/accounts/index.js";
import { registerHypothesisRoutes } from "./modules/hypotheses/index.js";
import { registerResearchRoutes } from "./modules/research/index.js";
import { JobService, registerJobRoutes } from "./modules/jobs/index.js";
import {
  registerSignalRoutes,
  ReviewService,
  SignalService,
  SourceService,
} from "./modules/signals/index.js";
import { PhiNotifier } from "./platform/events/phi-notifier.js";
import { buildCatalogueStack, type CatalogueStack } from "./catalogue-stack.js";
import { registerCapabilityRoutes } from "./modules/capabilities/index.js";
import { registerClaimRoutes } from "./modules/claims/index.js";
import { registerOfferRoutes, registerRecommendationRoutes } from "./modules/offers/index.js";
import { buildRoutingStack, type RoutingStack } from "./routing-stack.js";
import { buildEngagementStack, type EngagementStack } from "./engagement-stack.js";
import { registerEngagementRoutes, registerPublicRoutes } from "./modules/engagement/index.js";
import { buildResearchStack, type ResearchStack } from "./research-stack.js";
import { registerWorkshopRoutes } from "./modules/workshops/index.js";
import { buildWorkshopsStack, type WorkshopsStack } from "./workshops-stack.js";
import { buildQualificationStack, type QualificationStack } from "./qualification-stack.js";
import { registerQualificationRoutes } from "./modules/qualification/index.js";
import { registerOpportunityRoutes } from "./modules/opportunities/index.js";
import { buildContentStack, type ContentStack } from "./content-stack.js";
import { registerContentRoutes } from "./modules/content/index.js";
import { buildCampaignsStack, type CampaignsStack } from "./campaigns-stack.js";
import { registerCampaignRoutes } from "./modules/campaigns/index.js";
import {
  ConsentLookup,
  registerDraftRoutes,
  registerHistoryRoutes,
  registerReplyRoutes,
  registerWebhookRoutes,
} from "./modules/engagement/index.js";
import { buildRepliesStack, type RepliesStack } from "./replies-stack.js";
import { buildIntentStack, type IntentStack } from "./intent-stack.js";
import { registerIntentRoutes } from "./modules/intent/index.js";
import { registerContactRoutes } from "./modules/contacts/index.js";
import { buildPipelineStack, type PipelineStack } from "./pipeline-stack.js";
import { registerPipelineRoutes } from "./modules/opportunities/index.js";
import { registerAnalyticsRoutes } from "./modules/analytics/index.js";

// Composition root: builds the database, services and routes from configuration. The persistence is
// SQLite for the first version (ADR-015); the Postgres adapter replaces `SqliteDatabase` here.

export interface Services {
  db: SqliteDatabase;
  jobs: JobService;
  quarantine: QuarantineService;
  identity: IdentityService;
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
  replies: RepliesStack;
  intent: IntentStack;
  pipeline: PipelineStack;
  /** One per process, so operator alerts are rate limited across every path. */
  phiNotifier: PhiNotifier;
}

export function openDatabase(path: string): SqliteDatabase {
  const db = new SqliteDatabase(path);
  migrate(db);
  db.transaction((tx) => seedReference(tx));
  return db;
}

export function buildServices(config: AppConfig, db: SqliteDatabase): Services {
  const jobs = new JobService(db, {
    retry: {
      maxAttempts: config.jobs.maxAttempts,
      baseSeconds: config.jobs.backoffBaseSeconds,
      factor: config.jobs.backoffFactor,
      capSeconds: config.jobs.backoffCapSeconds,
      jitterRatio: 0.2,
    },
    concurrency: config.jobs.concurrency,
    queueDepthCap: config.jobs.queueDepthCap,
  });
  const signals = new SignalService(db, {
    excerptMaxChars: config.signals.excerptMaxChars,
    similarityThreshold: config.signals.similarityThreshold,
    retentionMonths: config.signals.retentionMonths,
  });
  const research = buildResearchStack({ db, config, jobs, signals });
  const catalogue = buildCatalogueStack({ db, config });
  const routing = buildRoutingStack({
    db,
    config,
    catalogue,
    hypotheses: research.hypotheses,
    gateway: research.gateway,
  });
  const quarantine = new QuarantineService(
    db,
    config.quarantineEncryptionKey ?? "dev-only-quarantine-key-not-for-production-use",
    config.retention.quarantineDays,
  );
  const engagement = buildEngagementStack({ db, config, routing });
  const phiNotifier = new PhiNotifier();
  const content = buildContentStack({
    db,
    config,
    gateway: research.gateway,
    accountRemaining: research.accountRemaining,
  });
  const campaigns = buildCampaignsStack({
    db,
    config,
    content,
    jobs,
    consent: new ConsentLookup(db),
  });
  return {
    db,
    phiNotifier,
    identity: new IdentityService(db),
    accounts: new AccountService(db),
    signals,
    signalReviews: new ReviewService(db),
    signalSources: new SourceService(db, config.signals.excerptMaxChars),
    quarantine,
    jobs,
    research,
    catalogue,
    routing,
    engagement,
    workshops: buildWorkshopsStack({
      db,
      config,
      catalogue,
      files: engagement.files,
      quarantine,
      notifier: phiNotifier,
      gateway: research.gateway,
      accountRemaining: research.accountRemaining,
      hypotheses: research.hypotheses,
    }),
    qualification: buildQualificationStack({
      db,
      config,
      gateway: research.gateway,
      accountRemaining: research.accountRemaining,
    }),
    content,
    campaigns,
    replies: buildRepliesStack({
      db,
      config,
      jobs,
      gateway: research.gateway,
      signals,
      email: campaigns.provider,
    }),
    intent: buildIntentStack({
      db,
      config,
      routing,
      capacity: catalogue.capacity,
      hypotheses: research.hypotheses,
      gateway: research.gateway,
      notifier: phiNotifier,
    }),
    pipeline: buildPipelineStack({ db, settings: config.pipeline, capacity: catalogue.capacity }),
  };
}

async function buildVerifier(config: AppConfig, logger: Logger): Promise<OidcVerifier> {
  if (config.oidc.useFake) {
    // Development and tests only: config refuses USE_FAKE_OIDC in production.
    const { FakeIssuer } = await import("../test-support/fake-oidc/issuer.js");
    const { startFakeOidcServer } = await import("../test-support/fake-oidc/server.js");
    const audience = config.oidc.audience ?? "gtm-engine";
    const issuerUrl = config.oidc.issuerUrl ?? "http://fake-idp.example.org";
    const issuer = await FakeIssuer.create({ issuer: issuerUrl, audience });
    const server = await startFakeOidcServer(issuer, 0);
    logger.warn({ jwksUri: server.jwksUri }, "using the FAKE OIDC issuer (development only)");
    return new OidcVerifier({
      issuer: issuerUrl,
      audience,
      fetchJwks: httpJwksFetcher(server.jwksUri),
    });
  }
  const issuerUrl = config.oidc.issuerUrl!;
  return new OidcVerifier({
    issuer: issuerUrl,
    audience: config.oidc.audience!,
    fetchJwks: httpJwksFetcher(`${issuerUrl.replace(/\/$/, "")}/.well-known/jwks.json`),
  });
}

export async function buildHttpApp(
  config: AppConfig,
  logger: Logger,
  services: Services,
  options: { onRoute?: (method: string, url: string) => void } = {},
) {
  const verifier = await buildVerifier(config, logger);
  const authz = createAuthz({
    verifier,
    resolve: (identity, correlationId) =>
      services.identity.resolvePrincipal(identity, correlationId),
    auditDenied: (event) => services.identity.recordDenied(event),
  });
  return buildServer({
    config,
    logger,
    phiGuardSink: createPhiGuardSink(services.db, services.phiNotifier),
    ...(options.onRoute ? { onRoute: options.onRoute } : {}),
    routes: async (app) => {
      registerHealthRoutes(app, { db: services.db, keysReady: () => verifier.keysReady() });
      registerIdentityRoutes(app, { db: services.db, service: services.identity, authz });
      registerAuditRoutes(app, { db: services.db, authz });
      registerAiInvocationRoutes(app, { db: services.db, authz });
      registerQuarantineRoutes(app, { db: services.db, service: services.quarantine, authz });
      registerJobRoutes(app, { service: services.jobs, authz });
      registerAccountRoutes(app, {
        db: services.db,
        service: services.accounts,
        authz,
        limits: config.imports,
      });
      registerResearchRoutes(app, {
        db: services.db,
        service: services.research.research,
        schedules: services.research.schedules,
        interpreter: services.research.interpreter,
        rules: services.research.rules,
        authz,
      });
      registerHypothesisRoutes(app, {
        db: services.db,
        service: services.research.hypotheses,
        review: services.research.review,
        authz,
      });
      registerClaimRoutes(app, {
        db: services.db,
        claims: services.catalogue.claims,
        review: services.catalogue.claimReview,
        authz,
      });
      registerOfferRoutes(app, {
        db: services.db,
        offers: services.catalogue.offers,
        status: services.catalogue.offerStatus,
        limitations: services.catalogue.limitations,
        capacity: services.catalogue.capacity,
        bookings: services.catalogue.bookings,
        scores: services.catalogue.scores,
        paidTypes: services.catalogue.paidTypes,
        authz,
      });
      await registerPublicRoutes(app, {
        requests: services.engagement.requests,
        delivery: services.engagement.delivery,
        formTokenKey: config.routing.formTokenKey,
        origins: config.routing.publicFormOrigins,
        postLimitPerMinute: config.routing.postRateLimitPerMinute,
        getLimitPerMinute: config.routing.getRateLimitPerMinute,
      });
      registerEngagementRoutes(app, {
        db: services.db,
        requests: services.engagement.requests,
        notices: services.engagement.notices,
        authz,
      });
      registerWorkshopRoutes(app, {
        db: services.db,
        workshops: services.workshops.workshops,
        participants: services.workshops.participants,
        artifacts: services.workshops.artifacts,
        findings: services.workshops.findings,
        suggest: services.workshops.suggest,
        briefs: services.workshops.briefs,
        outputs: services.workshops.outputs,
        effort: services.workshops.effort,
        artifactMaxBytes: services.workshops.artifactMaxBytes,
        authz,
      });
      registerQualificationRoutes(app, {
        db: services.db,
        qualifications: services.qualification.qualifications,
        evidence: services.qualification.evidence,
        facts: services.qualification.facts,
        reader: services.qualification.reader,
        outcomes: services.qualification.outcomes,
        scoping: services.qualification.scoping,
        rules: services.qualification.rules,
        assistant: config.qualification.ai ? services.qualification.assistant : undefined,
        authz,
      });
      registerOpportunityRoutes(app, {
        db: services.db,
        scopeRequests: services.qualification.scopeRequests,
        authz,
      });
      await registerWebhookRoutes(app, {
        db: services.db,
        ingress: services.replies.ingress,
        sources: services.replies.sources,
        authz,
      });
      registerHistoryRoutes(app, { history: services.replies.history, authz });
      registerDraftRoutes(app, { db: services.db, drafts: services.replies.drafts, authz });
      registerAnalyticsRoutes(app, {
        db: services.db,
        experiments: services.pipeline.experiments,
        kpis: services.pipeline.kpis,
        reports: services.pipeline.reports,
        authz,
      });
      registerPipelineRoutes(app, {
        db: services.db,
        pipeline: services.pipeline.pipeline,
        outcomes: services.pipeline.outcomes,
        crm: services.pipeline.crmSync,
        reader: services.pipeline.reader,
        authz,
      });
      registerContactRoutes(app, { db: services.db, authz });
      registerIntentRoutes(app, {
        db: services.db,
        actions: services.intent.actions,
        requests: services.intent.requests,
        authz,
      });
      await registerReplyRoutes(app, {
        db: services.db,
        replies: services.replies.replies,
        extracts: services.replies.extracts,
        authz,
      });
      await registerCampaignRoutes(app, {
        db: services.db,
        campaigns: services.campaigns.campaigns,
        messages: services.campaigns.messages,
        send: services.campaigns.send,
        settings: services.campaigns.settings,
        unsubscribe: services.campaigns.unsubscribe,
        publicLimitPerMinute: config.routing.getRateLimitPerMinute,
        authz,
      });
      registerContentRoutes(app, {
        db: services.db,
        opportunities: services.content.opportunities,
        assets: services.content.assets,
        assistant: services.content.assistant,
        authz,
      });
      registerRecommendationRoutes(app, {
        db: services.db,
        recommendations: services.routing.recommendations,
        ruleSets: services.routing.ruleSets,
        waitlist: services.routing.waitlist,
        authz,
      });
      registerCapabilityRoutes(app, {
        db: services.db,
        capabilities: services.catalogue.capabilities,
        authz,
      });
      registerSignalRoutes(app, {
        db: services.db,
        signals: services.signals,
        reviews: services.signalReviews,
        sources: services.signalSources,
        authz,
      });
    },
  });
}
