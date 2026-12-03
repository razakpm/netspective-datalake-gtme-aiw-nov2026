import type { SqliteDatabase } from "@gtm/db";
import { FakeEmail, MailpitEmail, SesEmail, type EmailProvider } from "@gtm/providers";
import type { AppConfig } from "./config/index.js";
import type { ContentStack } from "./content-stack.js";
import {
  CampaignService,
  EmailSettingsService,
  MessageService,
  SendService,
  UnsubscribeService,
} from "./modules/campaigns/index.js";
import type { JobService } from "./modules/jobs/index.js";
import type { ConsentReader } from "./modules/offers/index.js";
import type { Dispatcher } from "./platform/events/dispatcher.js";

// Composition of the campaigns stack (feature 009): the email provider chosen by EMAIL_PROVIDER (the fake
// by default; Mailpit in development only; SES with credentials), the job service for the send pipeline,
// and the content stack read through its public services. Sending is off unless EMAIL_SEND_ENABLED.

export interface CampaignsStackOptions {
  db: SqliteDatabase;
  config: AppConfig;
  content: ContentStack;
  jobs: JobService;
  consent: ConsentReader;
  /** Overrides the provider chosen by configuration (tests). */
  provider?: EmailProvider;
  /** Overrides EMAIL_SEND_ENABLED (tests). */
  sendingOn?: () => boolean;
  now?: () => Date;
}

export function emailProviderFor(config: AppConfig, now?: () => Date): EmailProvider {
  const e = config.email;
  if (e.provider === "ses" && e.ses) {
    return new SesEmail({ ...e.ses, ...(now ? { now } : {}) });
  }
  if (e.provider === "mailpit" && e.mailpitUrl) {
    return new MailpitEmail({
      url: e.mailpitUrl,
      production: config.env === "production",
      ...(now ? { now } : {}),
    });
  }
  return new FakeEmail(now);
}

export function buildCampaignsStack(o: CampaignsStackOptions) {
  const provider = o.provider ?? emailProviderFor(o.config, o.now);
  const sendingOn = o.sendingOn ?? (() => o.config.email.sendEnabled);
  const limits = o.config.email.rate;
  const settings = new EmailSettingsService(o.db, { provider, sendingOn, limits });
  const messages = new MessageService(o.db, o.content.assets, {
    unsubscribeKey: o.config.email.unsubscribeKey,
    publicBaseUrl: o.config.email.publicBaseUrl,
  });
  const campaigns = new CampaignService(o.db, o.content.assets, messages, o.consent, {
    businessTimeZone: o.config.catalogue.businessTimeZone,
    maxRecipients: o.config.content.maxRecipients,
    sendingOn,
  });
  campaigns.maxAttemptsValue = o.config.email.maxAttempts;
  const send = new SendService(o.db, provider, o.jobs, o.content.assets, messages, o.consent, {
    sendingOn,
    limits,
    maxAttempts: o.config.email.maxAttempts,
    ...(o.now ? { now: o.now } : {}),
  });
  const unsubscribe = new UnsubscribeService(o.db, o.config.email.unsubscribeKey, o.now);
  return { provider, settings, messages, campaigns, send, unsubscribe };
}

/** A queued message is released at once (the recurring email.release tick catches anything left). */
export function wireCampaignEvents(dispatcher: Dispatcher, stack: CampaignsStack): void {
  dispatcher.on("message.queued", () => {
    stack.send.release();
  });
}

export type CampaignsStack = ReturnType<typeof buildCampaignsStack>;
