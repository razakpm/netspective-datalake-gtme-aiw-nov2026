import type { SqliteDatabase } from "@gtm/db";
import {
  FakeCertificates,
  FakeEmail,
  HttpsCertificates,
  type CertificateFetcher,
  type EmailProvider,
} from "@gtm/providers";
import type { AppConfig } from "./config/index.js";
import {
  InboundReplies,
  NO_QUALIFICATION_FACTS,
  NO_WORKSHOP_FACTS,
  ConsentLookup,
  DraftService,
  EngagementHistoryService,
  EngagementProjector,
  EngagementRetention,
  ExtractService,
  ReplyService,
  WebhookIngress,
  WebhookProcessor,
  WebhookSourceService,
  type EngagementPorts,
} from "./modules/engagement/index.js";
import type { JobService } from "./modules/jobs/index.js";
import type { LlmGateway } from "./modules/providers/index.js";
import { SignalService } from "./modules/signals/index.js";
import { qualificationFacts } from "./modules/qualification/index.js";
import { noShowsSince, workshopFacts } from "./modules/workshops/index.js";

// Composition of the webhook, reply and engagement-history stack (feature 010). Workshops and qualification import the
// engagement module, so their facts reach it through ports filled here (research R-01). The certificate
// fetcher is the fake outside production unless configured otherwise. Extended by each later task.

export interface RepliesStackOptions {
  db: SqliteDatabase;
  config: AppConfig;
  jobs: JobService;
  /** The shared LLM gateway; without it the Reply Agent is off whatever `REPLY_AI` says. */
  gateway?: LlmGateway;
  /** The shared feature 003 signal service (confirmed buyer statements); built here when not given. */
  signals?: SignalService;
  /** The feature 009 email provider (replies go out through the same one); the fake when not given. */
  email?: EmailProvider;
  /** Overrides `REPLY_AI` (tests). */
  ai?: boolean;
  /** Overrides the certificate fetcher (tests). */
  certificates?: CertificateFetcher;
  now?: () => Date;
}

export function buildRepliesStack(o: RepliesStackOptions) {
  const certificates =
    o.certificates ??
    (o.config.env === "production" ? new HttpsCertificates() : new FakeCertificates());
  const ports: EngagementPorts = {
    workshops: { of: workshopFacts, noShowsSince },
    qualifications: { of: qualificationFacts },
  };
  void NO_WORKSHOP_FACTS;
  void NO_QUALIFICATION_FACTS;
  const sources = new WebhookSourceService(o.db, o.config.webhooks.secret, certificates);
  const ingress = new WebhookIngress(
    o.db,
    o.jobs,
    certificates,
    {
      ratePerMinute: o.config.webhooks.ratePerMinute,
      hmacWindowSeconds: o.config.webhooks.hmacWindowSeconds,
      snsWindowSeconds: o.config.webhooks.snsWindowSeconds,
      snsTopicArns: o.config.webhooks.snsTopicArns,
      secret: o.config.webhooks.secret,
    },
    o.now,
  );
  const processor = new WebhookProcessor(o.db, o.now);
  const inbound = new InboundReplies(
    { hashKey: o.config.suppressionHashKey, matchWindowDays: o.config.replies.matchWindowDays },
    o.now,
  );
  processor.inbound = inbound.handle;
  ingress.oversizedInbound = (tx, input) => inbound.store(tx, input);
  const replies = new ReplyService(o.db, {
    gateway: o.gateway ?? null,
    enabled: o.ai ?? o.config.replies.ai,
    capMicros: o.config.replies.aiCapMicros,
  });
  const projector = new EngagementProjector(o.db, ports, o.now);
  const history = new EngagementHistoryService(o.db);
  const signals =
    o.signals ??
    new SignalService(o.db, {
      excerptMaxChars: o.config.signals.excerptMaxChars,
      similarityThreshold: o.config.signals.similarityThreshold,
      retentionMonths: o.config.signals.retentionMonths,
    });
  const extracts = new ExtractService(o.db, signals);
  const drafts = new DraftService(o.db, {
    model: {
      gateway: o.gateway ?? null,
      enabled: o.ai ?? o.config.replies.ai,
      capMicros: o.config.replies.aiCapMicros,
    },
    provider: o.email ?? new FakeEmail(o.now),
    consent: new ConsentLookup(o.db),
    jobs: o.jobs,
    email: {
      unsubscribeKey: o.config.email.unsubscribeKey,
      publicBaseUrl: o.config.email.publicBaseUrl,
    },
  });
  return {
    certificates,
    ports,
    sources,
    ingress,
    processor,
    inbound,
    replies,
    projector,
    history,
    extracts,
    drafts,
    retention: new EngagementRetention(o.db, {
      rawDays: o.config.webhooks.rawRetentionDays,
      bodyDays: o.config.replies.bodyRetentionDays,
      now: o.now,
    }),
  };
}

export type RepliesStack = ReturnType<typeof buildRepliesStack>;
