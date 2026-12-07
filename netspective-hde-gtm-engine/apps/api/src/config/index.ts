import { z } from "zod";
import { ConfigError, type ConfigProblem } from "./problems.js";
import { checkEncryptedTransport } from "./tls.js";

export { ConfigError } from "./problems.js";
export type { ConfigProblem } from "./problems.js";

// Typed, fail-fast configuration (spec FR-045, FR-051, FR-053; research R-14, R-16).
//
// Defaults marked HYPOTHESIS come from the source documents and open questions and are starting
// points to be replaced by measured data (constitution XVIII). Every value is overridable through
// the environment. Retention periods are defined ONLY here: the retention registry (task T120) reads
// them from this config and defines no period values of its own.
// Secrets are read from the environment only and are never printed in an error.

const int = (fallback: number, min = 1, max = Number.MAX_SAFE_INTEGER) =>
  z.coerce.number().int().min(min).max(max).default(fallback);

const flag = z.enum(["true", "false"]).optional();

/** A decimal amount such as "2.00" (at most 6 decimals), kept as text until converted to micro-units. */
const amount = z
  .string()
  .regex(/^[0-9]{1,6}(\.[0-9]{1,6})?$/, "must be a decimal amount such as 2.00");
const money = (fallback: string) => amount.default(fallback);

/** Decimal text to integer micro-units, without floating point. */
export function toMicros(amount: string): number {
  const [whole = "0", frac = ""] = amount.split(".");
  return Number(whole) * 1_000_000 + Number(frac.padEnd(6, "0").slice(0, 6));
}

const commaList = (value: string): string[] =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

const postgresUrl = z.string({ error: "is required" }).refine(
  (value) => {
    try {
      const protocol = new URL(value).protocol;
      return protocol === "postgres:" || protocol === "postgresql:";
    } catch {
      return false;
    }
  },
  { message: "must be a postgres:// or postgresql:// URL" },
);

const httpUrl = z.string().refine(
  (value) => {
    try {
      const protocol = new URL(value).protocol;
      return protocol === "http:" || protocol === "https:";
    } catch {
      return false;
    }
  },
  { message: "must be an http:// or https:// URL" },
);

/** An IANA time zone name, checked with the platform's own tables. */
const timeZone = z.string().refine(
  (value) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  },
  { message: "must be a valid IANA time zone such as UTC or America/New_York" },
);

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ROLE: z.enum(["http", "worker", "both"]).default("both"),
  PORT: int(3000, 1, 65_535),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  DATABASE_URL: postgresUrl,

  // Request limits (HYPOTHESIS defaults: API 2 MiB, upload 10 MiB, webhook 1 MiB, skew +/-5 min).
  API_BODY_LIMIT_BYTES: int(2_097_152),
  UPLOAD_LIMIT_BYTES: int(10_485_760),
  WEBHOOK_BODY_LIMIT_BYTES: int(1_048_576),
  WEBHOOK_SKEW_SECONDS: int(300),

  // Jobs (HYPOTHESIS defaults: 5 attempts, 30 s base, factor 2, 1 h cap, 5 workers, depth cap 1000).
  JOB_MAX_ATTEMPTS: int(5),
  JOB_BACKOFF_BASE_SECONDS: int(30),
  JOB_BACKOFF_FACTOR: int(2),
  JOB_BACKOFF_CAP_SECONDS: int(3600),
  JOB_CONCURRENCY: int(5),
  JOB_QUEUE_DEPTH_CAP: int(1000),

  // Sessions and invitations (HYPOTHESIS defaults: 8 h absolute, 30 min idle, 7 days).
  SESSION_ABSOLUTE_SECONDS: int(28_800),
  SESSION_IDLE_SECONDS: int(1_800),
  INVITATION_EXPIRY_DAYS: int(7),

  // Retention (spec FR-053; open questions #17 and #24). Audit is removed by whole expired period.
  RETENTION_AUDIT_YEARS: int(7),
  RETENTION_AI_INVOCATION_MONTHS: int(12),
  RETENTION_WEBHOOK_BODY_DAYS: int(90),
  RETENTION_QUARANTINE_DAYS: int(30),
  RETENTION_JOB_DETAIL_DAYS: int(90),
  RETENTION_IDEMPOTENCY_HOURS: int(24),

  // Identity provider and providers. Fakes are for development and tests only (spec FR-045).
  OIDC_ISSUER_URL: httpUrl.optional(),
  OIDC_AUDIENCE: z.string().min(1).optional(),
  USE_FAKE_OIDC: flag,
  USE_FAKE_PROVIDERS: flag,

  // Application-layer key for quarantined content (research R-16, R-19). The value lives in the
  // environment or secret manager, never in the database.
  QUARANTINE_ENCRYPTION_KEY: z.string().min(32).optional(),

  // Feature 002 (HYPOTHESIS defaults: 5 MiB and 5,000 rows per import). The key makes the erasure
  // marker's email hash unguessable; it is required in production.
  SUPPRESSION_HASH_KEY: z.string().min(32).optional(),
  IMPORT_MAX_BYTES: int(5_242_880),
  IMPORT_MAX_ROWS: int(5000),

  // Feature 003 (HYPOTHESIS defaults: excerpt ceiling 300 characters, similarity 0.85, retention 36 months).
  SIGNAL_EXCERPT_MAX_CHARS: int(300, 0, 1000),
  SIGNAL_SIMILARITY_THRESHOLD: z.coerce.number().min(0.5).max(1).default(0.85),
  SIGNAL_RETENTION_MONTHS: int(36),
  SIGNAL_FRESHNESS_JOB_ENABLED: flag,
  SIGNAL_RETENTION_JOB_ENABLED: flag,

  // Feature 004 (HYPOTHESIS defaults: 10 sources, 2.00 per run, 20.00 per account per calendar month,
  // 2 repair retries, 90 days to stale, 0.20 per interpretation). Amounts are in the configured currency
  // unit and held as integer micro-units. Rates are micro-units per 1,000 tokens (estimates).
  LLM_PROVIDER: z.enum(["fake", "anthropic"]).default("fake"),
  ANTHROPIC_API_KEY: z.string().min(8).optional(),
  LLM_MODEL_EXTRACTION: z.string().min(1).default("claude-haiku-5-5"),
  LLM_MODEL_SYNTHESIS: z.string().min(1).default("claude-sonnet-5-5"),
  LLM_RATE_EXTRACTION_IN: int(1000, 0),
  LLM_RATE_EXTRACTION_OUT: int(5000, 0),
  LLM_RATE_SYNTHESIS_IN: int(3000, 0),
  LLM_RATE_SYNTHESIS_OUT: int(15000, 0),
  RESEARCH_MAX_SOURCES: int(10, 1, 25),
  RESEARCH_RUN_COST_CAP: money("2.00"),
  RESEARCH_ACCOUNT_MONTHLY_CAP: money("20.00"),
  RESEARCH_MAX_RETRIES: int(2, 0, 5),
  INTERPRETATION_COST_CAP: money("0.20"),
  RESEARCH_WEB_FETCH_ENABLED: flag,
  RESEARCH_FETCH_TIMEOUT_MS: int(10_000, 100),
  RESEARCH_MAX_PAGE_BYTES: int(1_048_576, 1024),
  HYPOTHESIS_STALE_DAYS: int(90),
  // Feature 005 (hypotheses, open question #48).
  BUSINESS_TIME_ZONE: timeZone.default("UTC"),
  OFFER_SCORE_MIN: int(1, 0, 100),
  OFFER_SCORE_MAX: int(5, 1, 100),
  CLAIM_EVIDENCE_DEFAULT_EXPIRY_MONTHS: int(12, 1, 60),

  // Feature 006 (hypotheses, open question #51): public forms, register delivery and routing.
  PUBLIC_FORM_ORIGINS: z.string().default(""),
  PUBLIC_POST_RATE_LIMIT_PER_MINUTE: int(20),
  PUBLIC_GET_RATE_LIMIT_PER_MINUTE: int(120),
  FORM_MIN_SECONDS: int(3, 0, 3600),
  FORM_MAX_AGE_HOURS: int(24, 1, 720),
  PUBLIC_DEDUPE_SECONDS: int(60, 0, 3600),
  REGISTER_LINK_TTL_HOURS: int(24, 1, 720),
  REGISTER_FILE_KEY: z.string().min(1).default("ccda-to-fhir-mapping-decision-register.pdf"),
  FILE_STORAGE_DIR: z.string().min(1).default("./var/files"),
  DOWNLOAD_SIGNING_KEY: z.string().min(32).optional(),
  FORM_TOKEN_KEY: z.string().min(32).optional(),
  RECOMMENDATION_AI: z.enum(["on", "off"]).default("off"),
  SUPPORTED_MIN_BAND: z.enum(["low", "medium", "high"]).default("medium"),

  // Feature 007 (hypotheses, open question #53): workshops, calendar, artifacts, outputs, retention.
  CALENDAR_PROVIDER: z.enum(["none", "fake", "google"]).default("none"),
  CALENDAR_GOOGLE_ENABLED: flag,
  GOOGLE_CALENDAR_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(8).optional(),
  GOOGLE_REFRESH_TOKEN: z.string().min(8).optional(),
  WORKSHOP_AI: z.enum(["on", "off"]).default("off"),
  // Falls back to INTERPRETATION_COST_CAP when unset.
  WORKSHOP_AI_CAP: amount.optional(),
  PDF_RENDERER: z.enum(["fake", "playwright"]).optional(),
  WORKSHOP_MINUTES_OFFER_1: int(45, 15, 240),
  WORKSHOP_MINUTES_OFFER_6: int(90, 15, 240),
  WORKSHOP_ARTIFACT_MAX_BYTES: int(1_048_576, 1, 10_485_760),
  WORKSHOP_ARTIFACT_KINDS: z
    .string()
    .default(
      "specification,timeline,scrubbed_rejection_log,interface_description,field_list,other_non_phi",
    )
    .refine(
      (value) => {
        const kinds = commaList(value);
        return kinds.length > 0 && kinds.every((kind) => /^[a-z][a-z0-9_]{1,59}$/.test(kind));
      },
      { message: "must be a comma separated list of lower_case kind names" },
    ),
  WORKSHOP_UPLOAD_QUARANTINE: flag,
  WORKSHOP_RETENTION_MONTHS: int(12, 1, 120),
  WORKSHOP_RETENTION_JOB_ENABLED: flag,
  OUTPUT_MAX_CHARS: int(3500, 500, 20_000),

  // Feature 008 (hypotheses, open question #56): qualification assistant and the scoping-call target.
  QUALIFICATION_AI: z.enum(["on", "off"]).default("off"),
  // Falls back to the workshop cap, then INTERPRETATION_COST_CAP, when unset.
  QUALIFICATION_AI_CAP: amount.optional(),
  QUALIFICATION_NOTES_MAX: int(8000, 500, 50_000),
  SCOPING_TARGET_BUSINESS_DAYS: int(5, 1, 30),
  SCOPING_APPROACHING_DAYS: int(2, 0, 10),

  // Feature 009 (hypotheses, open questions #57 and #58): content, campaigns and the email provider.
  EMAIL_PROVIDER: z.enum(["fake", "mailpit", "ses"]).default("fake"),
  EMAIL_SEND_ENABLED: flag,
  MAILPIT_URL: httpUrl.optional(),
  AWS_REGION: z
    .string()
    .regex(/^[a-z]{2}(-[a-z]+)+-\d$/, "must be an AWS region such as us-east-1")
    .optional(),
  AWS_ACCESS_KEY_ID: z.string().min(16).optional(),
  AWS_SECRET_ACCESS_KEY: z.string().min(16).optional(),
  UNSUBSCRIBE_SIGNING_KEY: z.string().min(32).optional(),
  PUBLIC_BASE_URL: httpUrl.optional(),
  EMAIL_RATE_PER_SECOND: int(2, 1, 100),
  EMAIL_RATE_PER_HOUR: int(200, 1, 100_000),
  EMAIL_RATE_PER_DOMAIN_PER_HOUR: int(20, 1, 10_000),
  EMAIL_MAX_ATTEMPTS: int(5, 1, 50),
  CONTENT_AI: z.enum(["on", "off"]).default("off"),
  // Falls back to the workshop cap, then INTERPRETATION_COST_CAP, when unset.
  CONTENT_AI_CAP: amount.optional(),
  CAMPAIGN_MAX_RECIPIENTS: int(500, 1, 5000),
  // Feature 010 (hypotheses unless noted, open question #59): webhooks, replies and the engagement history.
  REPLY_AI: z.enum(["on", "off"]).default("off"),
  // Falls back to CONTENT_AI_CAP, then the workshop cap, then INTERPRETATION_COST_CAP.
  REPLY_AI_CAP: amount.optional(),
  WEBHOOK_MAX_BODY_BYTES: int(262_144, 1024, 1_048_576),
  WEBHOOK_RATE_PER_MINUTE: int(120, 1, 10_000),
  WEBHOOK_HMAC_WINDOW_SECONDS: int(300, 30, 86_400),
  WEBHOOK_SNS_WINDOW_SECONDS: int(3600, 30, 86_400),
  WEBHOOK_SNS_TOPIC_ARNS: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.string().regex(/^arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]{1,256}$/))),
  REPLY_MATCH_WINDOW_DAYS: int(30, 1, 365),
  // Decided by the project owner on 2026-12-03: 3 months.
  REPLY_BODY_RETENTION_DAYS: int(90, 1, 3650),
  WEBHOOK_RAW_RETENTION_DAYS: int(90, 1, 3650),
  ENGAGEMENT_PROJECT_EVERY_SECONDS: int(60, 5, 86_400),
  // Feature 011 (hypotheses, open question #60): intent assessment and next best action.
  INTENT_AI: z.enum(["on", "off"]).default("off"),
  // Falls back to CONTENT_AI_CAP, then the workshop cap, then INTERPRETATION_COST_CAP.
  INTENT_AI_CAP: amount.optional(),
  INTENT_WATCH_EVERY_SECONDS: int(30, 5, 3600),
  INTENT_BATCH_SECONDS: int(10, 0, 600),
  INTENT_NIGHTLY_AT: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .default("02:00"),
  // Feature 012 (hypotheses, open question #61): pipeline, experiments and analytics.
  // No real CRM adapter exists yet (open question #15); "fake" is for tests.
  CRM_PROVIDER: z.enum(["none", "fake"]).default("none"),
  CRM_MAX_ATTEMPTS: int(8, 1, 50),
  PIPELINE_WATCH_EVERY_SECONDS: int(30, 5, 3600),
  ANALYTICS_INGEST_EVERY_SECONDS: int(60, 5, 3600),
});

type Env = z.infer<typeof EnvSchema>;

export interface AppConfig {
  env: Env["NODE_ENV"];
  role: Env["APP_ROLE"];
  port: number;
  logLevel: Env["LOG_LEVEL"];
  databaseUrl: string;
  limits: {
    apiBodyBytes: number;
    uploadBytes: number;
    webhookBodyBytes: number;
    webhookSkewSeconds: number;
  };
  jobs: {
    maxAttempts: number;
    backoffBaseSeconds: number;
    backoffFactor: number;
    backoffCapSeconds: number;
    concurrency: number;
    queueDepthCap: number;
  };
  session: { absoluteSeconds: number; idleSeconds: number };
  invitationExpiryDays: number;
  retention: {
    auditYears: number;
    aiInvocationMonths: number;
    webhookBodyDays: number;
    quarantineDays: number;
    jobDetailDays: number;
    idempotencyHours: number;
  };
  oidc: { issuerUrl: string | undefined; audience: string | undefined; useFake: boolean };
  providers: { useFake: boolean };
  quarantineEncryptionKey: string | undefined;
  suppressionHashKey: string;
  imports: { maxBytes: number; maxRows: number };
  signals: {
    excerptMaxChars: number;
    similarityThreshold: number;
    retentionMonths: number;
    freshnessJobEnabled: boolean;
    retentionJobEnabled: boolean;
  };
  llm: {
    provider: "fake" | "anthropic";
    apiKey: string | undefined;
    models: { extraction: string; synthesis: string };
    rates: {
      extraction: { inMicrosPer1k: number; outMicrosPer1k: number };
      synthesis: { inMicrosPer1k: number; outMicrosPer1k: number };
    };
  };
  research: {
    maxSources: number;
    runCapMicros: number;
    accountMonthlyCapMicros: number;
    maxRetries: number;
    interpretationCapMicros: number;
    webFetchEnabled: boolean;
    fetchTimeoutMs: number;
    maxPageBytes: number;
    hypothesisStaleDays: number;
  };
  /** Feature 005 catalogue settings; every value is a hypothesis. */
  catalogue: {
    businessTimeZone: string;
    scoreMin: number;
    scoreMax: number;
    evidenceDefaultExpiryMonths: number;
  };
  /** Feature 006 public forms, register delivery and routing; every value is a hypothesis. */
  routing: {
    publicFormOrigins: string[];
    postRateLimitPerMinute: number;
    getRateLimitPerMinute: number;
    formMinSeconds: number;
    formMaxAgeHours: number;
    dedupeSeconds: number;
    registerLinkTtlHours: number;
    registerFileKey: string;
    fileStorageDir: string;
    downloadSigningKey: string;
    formTokenKey: string;
    recommendationAi: boolean;
    supportedMinBand: "low" | "medium" | "high";
  };
  /** Feature 007 workshops; every value is a hypothesis. */
  workshops: {
    ai: boolean;
    aiCapMicros: number;
    pdfRenderer: "fake" | "playwright";
    minutes: { offer1: number; offer6: number };
    artifactMaxBytes: number;
    artifactKinds: string[];
    uploadQuarantine: boolean;
    retentionMonths: number;
    retentionJobEnabled: boolean;
    outputMaxChars: number;
  };
  /** Feature 008 qualification; every value is a hypothesis. */
  qualification: {
    ai: boolean;
    aiCapMicros: number;
    notesMax: number;
    scopingTargetBusinessDays: number;
    scopingApproachingDays: number;
  };
  /** Feature 009 email sending. Secrets are present only when set; they are never printed. */
  email: {
    provider: "fake" | "mailpit" | "ses";
    sendEnabled: boolean;
    mailpitUrl: string | undefined;
    ses: { region: string; accessKeyId: string; secretAccessKey: string } | undefined;
    unsubscribeKey: string;
    publicBaseUrl: string;
    rate: { perSecond: number; perHour: number; perDomainPerHour: number };
    maxAttempts: number;
  };
  /** Feature 009 content and campaigns; every value is a hypothesis. */
  content: { ai: boolean; aiCapMicros: number; maxRecipients: number };
  /** Feature 010 webhooks. Secrets are read by name only through `secret`, never held as data. */
  webhooks: {
    maxBodyBytes: number;
    ratePerMinute: number;
    hmacWindowSeconds: number;
    snsWindowSeconds: number;
    snsTopicArns: string[];
    rawRetentionDays: number;
    secret: (name: string) => string | undefined;
  };
  /** Feature 010 replies and the engagement history. */
  replies: {
    ai: boolean;
    aiCapMicros: number;
    matchWindowDays: number;
    bodyRetentionDays: number;
    projectEverySeconds: number;
  };
  /** Feature 011 intent assessment and next best action (hypotheses, open question #60). */
  intent: {
    ai: boolean;
    aiCapMicros: number;
    watchEverySeconds: number;
    batchSeconds: number;
    /** HH:MM, business time. */
    nightlyAt: string;
  };
  /** Feature 012 pipeline, experiments and analytics (hypotheses, open question #61). */
  pipeline: {
    watchEverySeconds: number;
    ingestEverySeconds: number;
    crmProvider: "none" | "fake";
    crmMaxAttempts: number;
  };
  /** Feature 007 calendar. The Google credentials are present only with the google provider. */
  calendar: {
    provider: "none" | "fake" | "google";
    google:
      | { calendarId: string; clientId: string; clientSecret: string; refreshToken: string }
      | undefined;
  };
  /** Values the logger must scrub wherever they appear (see logging/logger.ts). */
  secretValues: string[];
}

function secretsFrom(env: Env): string[] {
  const values: string[] = [];
  try {
    const url = new URL(env.DATABASE_URL);
    if (url.password) values.push(decodeURIComponent(url.password));
  } catch {
    // Reported by the schema check.
  }
  if (env.QUARANTINE_ENCRYPTION_KEY) values.push(env.QUARANTINE_ENCRYPTION_KEY);
  if (env.SUPPRESSION_HASH_KEY) values.push(env.SUPPRESSION_HASH_KEY);
  if (env.ANTHROPIC_API_KEY) values.push(env.ANTHROPIC_API_KEY);
  if (env.DOWNLOAD_SIGNING_KEY) values.push(env.DOWNLOAD_SIGNING_KEY);
  if (env.FORM_TOKEN_KEY) values.push(env.FORM_TOKEN_KEY);
  if (env.GOOGLE_CALENDAR_ID) values.push(env.GOOGLE_CALENDAR_ID);
  if (env.GOOGLE_CLIENT_ID) values.push(env.GOOGLE_CLIENT_ID);
  if (env.GOOGLE_CLIENT_SECRET) values.push(env.GOOGLE_CLIENT_SECRET);
  if (env.GOOGLE_REFRESH_TOKEN) values.push(env.GOOGLE_REFRESH_TOKEN);
  return values;
}

/** Parse and validate configuration. Throws ConfigError naming every problem; never prints values. */
export function loadConfig(source: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((issue) => ({
        variable: String(issue.path[0] ?? "(config)"),
        message: issue.message,
      })),
    );
  }

  const env = parsed.data;
  const production = env.NODE_ENV === "production";
  // Webhook signing secrets are looked up by variable name only (feature 010, research R-19).
  const webhookSecrets: Record<string, string | undefined> = Object.fromEntries(
    Object.entries(source).filter(([k]) => /^WEBHOOK_(PREVIOUS_)?SECRET_[A-Z0-9_]{1,60}$/.test(k)),
  );
  const problems: ConfigProblem[] = [];

  if (env.OFFER_SCORE_MAX <= env.OFFER_SCORE_MIN) {
    problems.push({ variable: "OFFER_SCORE_MAX", message: "must be greater than OFFER_SCORE_MIN" });
  }

  const useFakeOidc = env.USE_FAKE_OIDC === undefined ? !production : env.USE_FAKE_OIDC === "true";
  const useFakeProviders =
    env.USE_FAKE_PROVIDERS === undefined ? !production : env.USE_FAKE_PROVIDERS === "true";

  if (production) {
    if (useFakeOidc) {
      problems.push({
        variable: "USE_FAKE_OIDC",
        message: "the fake OIDC issuer is not allowed in production",
      });
    }
    if (useFakeProviders) {
      problems.push({
        variable: "USE_FAKE_PROVIDERS",
        message: "fake providers are not allowed in production",
      });
    }
    if (env.OIDC_ISSUER_URL === undefined) {
      problems.push({ variable: "OIDC_ISSUER_URL", message: "is required in production" });
    }
    if (env.OIDC_AUDIENCE === undefined) {
      problems.push({ variable: "OIDC_AUDIENCE", message: "is required in production" });
    }
    if (env.QUARANTINE_ENCRYPTION_KEY === undefined) {
      problems.push({
        variable: "QUARANTINE_ENCRYPTION_KEY",
        message: "is required in production",
      });
    }
    if (env.SUPPRESSION_HASH_KEY === undefined) {
      problems.push({ variable: "SUPPRESSION_HASH_KEY", message: "is required in production" });
    }
    if (env.DOWNLOAD_SIGNING_KEY === undefined) {
      problems.push({ variable: "DOWNLOAD_SIGNING_KEY", message: "is required in production" });
    }
    if (env.FORM_TOKEN_KEY === undefined) {
      problems.push({ variable: "FORM_TOKEN_KEY", message: "is required in production" });
    }
    if (env.LLM_PROVIDER === "fake") {
      problems.push({
        variable: "LLM_PROVIDER",
        message: "the fake language model is not allowed in production",
      });
    }
    if (env.CALENDAR_PROVIDER === "fake") {
      problems.push({
        variable: "CALENDAR_PROVIDER",
        message: "the fake calendar is not allowed in production",
      });
    }
    if (env.PDF_RENDERER !== "playwright") {
      problems.push({
        variable: "PDF_RENDERER",
        message: "must be playwright in production",
      });
    }
    problems.push(
      ...checkEncryptedTransport({
        databaseUrl: env.DATABASE_URL,
        oidcIssuerUrl: env.OIDC_ISSUER_URL,
      }),
    );
  }

  // Feature 009: real sending needs a real provider, its credentials, a signing key and a public base URL.
  const sendEnabled = env.EMAIL_SEND_ENABLED === "true";
  if (production && sendEnabled) {
    if (env.EMAIL_PROVIDER !== "ses") {
      problems.push({
        variable: "EMAIL_PROVIDER",
        message: "must be ses when EMAIL_SEND_ENABLED is true in production",
      });
    }
    for (const [variable, value] of [
      ["UNSUBSCRIBE_SIGNING_KEY", env.UNSUBSCRIBE_SIGNING_KEY],
      ["PUBLIC_BASE_URL", env.PUBLIC_BASE_URL],
    ] as const) {
      if (value === undefined) {
        problems.push({
          variable,
          message: "is required when EMAIL_SEND_ENABLED is true in production",
        });
      }
    }
  }
  if (env.EMAIL_PROVIDER === "ses") {
    for (const [variable, value] of [
      ["AWS_REGION", env.AWS_REGION],
      ["AWS_ACCESS_KEY_ID", env.AWS_ACCESS_KEY_ID],
      ["AWS_SECRET_ACCESS_KEY", env.AWS_SECRET_ACCESS_KEY],
    ] as const) {
      if (value === undefined)
        problems.push({ variable, message: "is required with EMAIL_PROVIDER=ses" });
    }
  }
  if (env.EMAIL_PROVIDER === "mailpit") {
    if (production) {
      problems.push({ variable: "EMAIL_PROVIDER", message: "mailpit is for development only" });
    }
    if (env.MAILPIT_URL === undefined) {
      problems.push({
        variable: "MAILPIT_URL",
        message: "is required with EMAIL_PROVIDER=mailpit",
      });
    }
  }

  if (env.LLM_PROVIDER === "anthropic" && env.ANTHROPIC_API_KEY === undefined) {
    problems.push({
      variable: "ANTHROPIC_API_KEY",
      message: "is required with LLM_PROVIDER=anthropic",
    });
  }

  const google = {
    calendarId: env.GOOGLE_CALENDAR_ID,
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    refreshToken: env.GOOGLE_REFRESH_TOKEN,
  };
  if (env.CALENDAR_PROVIDER === "google") {
    if (env.CALENDAR_GOOGLE_ENABLED !== "true") {
      problems.push({
        variable: "CALENDAR_GOOGLE_ENABLED",
        message: "must be true to use CALENDAR_PROVIDER=google",
      });
    }
    for (const [variable, value] of [
      ["GOOGLE_CALENDAR_ID", google.calendarId],
      ["GOOGLE_CLIENT_ID", google.clientId],
      ["GOOGLE_CLIENT_SECRET", google.clientSecret],
      ["GOOGLE_REFRESH_TOKEN", google.refreshToken],
    ] as const) {
      if (value === undefined) {
        problems.push({ variable, message: "is required with CALENDAR_PROVIDER=google" });
      }
    }
  }

  if (problems.length > 0) throw new ConfigError(problems);

  return {
    env: env.NODE_ENV,
    role: env.APP_ROLE,
    port: env.PORT,
    logLevel: env.LOG_LEVEL,
    databaseUrl: env.DATABASE_URL,
    limits: {
      apiBodyBytes: env.API_BODY_LIMIT_BYTES,
      uploadBytes: env.UPLOAD_LIMIT_BYTES,
      webhookBodyBytes: env.WEBHOOK_BODY_LIMIT_BYTES,
      webhookSkewSeconds: env.WEBHOOK_SKEW_SECONDS,
    },
    jobs: {
      maxAttempts: env.JOB_MAX_ATTEMPTS,
      backoffBaseSeconds: env.JOB_BACKOFF_BASE_SECONDS,
      backoffFactor: env.JOB_BACKOFF_FACTOR,
      backoffCapSeconds: env.JOB_BACKOFF_CAP_SECONDS,
      concurrency: env.JOB_CONCURRENCY,
      queueDepthCap: env.JOB_QUEUE_DEPTH_CAP,
    },
    session: {
      absoluteSeconds: env.SESSION_ABSOLUTE_SECONDS,
      idleSeconds: env.SESSION_IDLE_SECONDS,
    },
    invitationExpiryDays: env.INVITATION_EXPIRY_DAYS,
    retention: {
      auditYears: env.RETENTION_AUDIT_YEARS,
      aiInvocationMonths: env.RETENTION_AI_INVOCATION_MONTHS,
      webhookBodyDays: env.RETENTION_WEBHOOK_BODY_DAYS,
      quarantineDays: env.RETENTION_QUARANTINE_DAYS,
      jobDetailDays: env.RETENTION_JOB_DETAIL_DAYS,
      idempotencyHours: env.RETENTION_IDEMPOTENCY_HOURS,
    },
    oidc: { issuerUrl: env.OIDC_ISSUER_URL, audience: env.OIDC_AUDIENCE, useFake: useFakeOidc },
    providers: { useFake: useFakeProviders },
    quarantineEncryptionKey: env.QUARANTINE_ENCRYPTION_KEY,
    suppressionHashKey:
      env.SUPPRESSION_HASH_KEY ?? "dev-only-suppression-hash-key-not-for-production-use",
    imports: { maxBytes: env.IMPORT_MAX_BYTES, maxRows: env.IMPORT_MAX_ROWS },
    llm: {
      provider: env.LLM_PROVIDER,
      apiKey: env.ANTHROPIC_API_KEY,
      models: { extraction: env.LLM_MODEL_EXTRACTION, synthesis: env.LLM_MODEL_SYNTHESIS },
      rates: {
        extraction: {
          inMicrosPer1k: env.LLM_RATE_EXTRACTION_IN,
          outMicrosPer1k: env.LLM_RATE_EXTRACTION_OUT,
        },
        synthesis: {
          inMicrosPer1k: env.LLM_RATE_SYNTHESIS_IN,
          outMicrosPer1k: env.LLM_RATE_SYNTHESIS_OUT,
        },
      },
    },
    research: {
      maxSources: env.RESEARCH_MAX_SOURCES,
      runCapMicros: toMicros(env.RESEARCH_RUN_COST_CAP),
      accountMonthlyCapMicros: toMicros(env.RESEARCH_ACCOUNT_MONTHLY_CAP),
      maxRetries: env.RESEARCH_MAX_RETRIES,
      interpretationCapMicros: toMicros(env.INTERPRETATION_COST_CAP),
      webFetchEnabled: env.RESEARCH_WEB_FETCH_ENABLED === "true",
      fetchTimeoutMs: env.RESEARCH_FETCH_TIMEOUT_MS,
      maxPageBytes: env.RESEARCH_MAX_PAGE_BYTES,
      hypothesisStaleDays: env.HYPOTHESIS_STALE_DAYS,
    },
    signals: {
      excerptMaxChars: env.SIGNAL_EXCERPT_MAX_CHARS,
      similarityThreshold: env.SIGNAL_SIMILARITY_THRESHOLD,
      retentionMonths: env.SIGNAL_RETENTION_MONTHS,
      freshnessJobEnabled: env.SIGNAL_FRESHNESS_JOB_ENABLED === "true",
      retentionJobEnabled: env.SIGNAL_RETENTION_JOB_ENABLED === "true",
    },
    catalogue: {
      businessTimeZone: env.BUSINESS_TIME_ZONE,
      scoreMin: env.OFFER_SCORE_MIN,
      scoreMax: env.OFFER_SCORE_MAX,
      evidenceDefaultExpiryMonths: env.CLAIM_EVIDENCE_DEFAULT_EXPIRY_MONTHS,
    },
    routing: {
      publicFormOrigins: env.PUBLIC_FORM_ORIGINS.split(",")
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
      postRateLimitPerMinute: env.PUBLIC_POST_RATE_LIMIT_PER_MINUTE,
      getRateLimitPerMinute: env.PUBLIC_GET_RATE_LIMIT_PER_MINUTE,
      formMinSeconds: env.FORM_MIN_SECONDS,
      formMaxAgeHours: env.FORM_MAX_AGE_HOURS,
      dedupeSeconds: env.PUBLIC_DEDUPE_SECONDS,
      registerLinkTtlHours: env.REGISTER_LINK_TTL_HOURS,
      registerFileKey: env.REGISTER_FILE_KEY,
      fileStorageDir: env.FILE_STORAGE_DIR,
      downloadSigningKey:
        env.DOWNLOAD_SIGNING_KEY ?? "dev-only-download-signing-key-not-for-production",
      formTokenKey: env.FORM_TOKEN_KEY ?? "dev-only-form-token-key-not-for-production-use",
      recommendationAi: env.RECOMMENDATION_AI === "on",
      supportedMinBand: env.SUPPORTED_MIN_BAND,
    },
    workshops: {
      ai: env.WORKSHOP_AI === "on",
      aiCapMicros: toMicros(env.WORKSHOP_AI_CAP ?? env.INTERPRETATION_COST_CAP),
      pdfRenderer: env.PDF_RENDERER ?? "fake",
      minutes: { offer1: env.WORKSHOP_MINUTES_OFFER_1, offer6: env.WORKSHOP_MINUTES_OFFER_6 },
      artifactMaxBytes: env.WORKSHOP_ARTIFACT_MAX_BYTES,
      artifactKinds: commaList(env.WORKSHOP_ARTIFACT_KINDS),
      uploadQuarantine: env.WORKSHOP_UPLOAD_QUARANTINE !== "false",
      retentionMonths: env.WORKSHOP_RETENTION_MONTHS,
      retentionJobEnabled: env.WORKSHOP_RETENTION_JOB_ENABLED === "true",
      outputMaxChars: env.OUTPUT_MAX_CHARS,
    },
    qualification: {
      ai: env.QUALIFICATION_AI === "on",
      aiCapMicros: toMicros(
        env.QUALIFICATION_AI_CAP ?? env.WORKSHOP_AI_CAP ?? env.INTERPRETATION_COST_CAP,
      ),
      notesMax: env.QUALIFICATION_NOTES_MAX,
      scopingTargetBusinessDays: env.SCOPING_TARGET_BUSINESS_DAYS,
      scopingApproachingDays: env.SCOPING_APPROACHING_DAYS,
    },
    email: {
      provider: env.EMAIL_PROVIDER,
      sendEnabled,
      mailpitUrl: env.MAILPIT_URL,
      ses:
        env.EMAIL_PROVIDER === "ses" &&
        env.AWS_REGION !== undefined &&
        env.AWS_ACCESS_KEY_ID !== undefined &&
        env.AWS_SECRET_ACCESS_KEY !== undefined
          ? {
              region: env.AWS_REGION,
              accessKeyId: env.AWS_ACCESS_KEY_ID,
              secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
            }
          : undefined,
      unsubscribeKey:
        env.UNSUBSCRIBE_SIGNING_KEY ?? "dev-only-unsubscribe-signing-key-not-for-production",
      publicBaseUrl: env.PUBLIC_BASE_URL ?? "http://localhost:3000",
      rate: {
        perSecond: env.EMAIL_RATE_PER_SECOND,
        perHour: env.EMAIL_RATE_PER_HOUR,
        perDomainPerHour: env.EMAIL_RATE_PER_DOMAIN_PER_HOUR,
      },
      maxAttempts: env.EMAIL_MAX_ATTEMPTS,
    },
    content: {
      ai: env.CONTENT_AI === "on",
      aiCapMicros: toMicros(
        env.CONTENT_AI_CAP ?? env.WORKSHOP_AI_CAP ?? env.INTERPRETATION_COST_CAP,
      ),
      maxRecipients: env.CAMPAIGN_MAX_RECIPIENTS,
    },
    webhooks: {
      maxBodyBytes: env.WEBHOOK_MAX_BODY_BYTES,
      ratePerMinute: env.WEBHOOK_RATE_PER_MINUTE,
      hmacWindowSeconds: env.WEBHOOK_HMAC_WINDOW_SECONDS,
      snsWindowSeconds: env.WEBHOOK_SNS_WINDOW_SECONDS,
      snsTopicArns: env.WEBHOOK_SNS_TOPIC_ARNS,
      rawRetentionDays: env.WEBHOOK_RAW_RETENTION_DAYS,
      secret: (name: string) =>
        /^WEBHOOK_(PREVIOUS_)?SECRET_[A-Z0-9_]{1,60}$/.test(name)
          ? webhookSecrets[name]
          : undefined,
    },
    replies: {
      ai: env.REPLY_AI === "on",
      aiCapMicros: toMicros(
        env.REPLY_AI_CAP ??
          env.CONTENT_AI_CAP ??
          env.WORKSHOP_AI_CAP ??
          env.INTERPRETATION_COST_CAP,
      ),
      matchWindowDays: env.REPLY_MATCH_WINDOW_DAYS,
      bodyRetentionDays: env.REPLY_BODY_RETENTION_DAYS,
      projectEverySeconds: env.ENGAGEMENT_PROJECT_EVERY_SECONDS,
    },
    intent: {
      ai: env.INTENT_AI === "on",
      aiCapMicros: toMicros(
        env.INTENT_AI_CAP ??
          env.CONTENT_AI_CAP ??
          env.WORKSHOP_AI_CAP ??
          env.INTERPRETATION_COST_CAP,
      ),
      watchEverySeconds: env.INTENT_WATCH_EVERY_SECONDS,
      batchSeconds: env.INTENT_BATCH_SECONDS,
      nightlyAt: env.INTENT_NIGHTLY_AT,
    },
    pipeline: {
      watchEverySeconds: env.PIPELINE_WATCH_EVERY_SECONDS,
      ingestEverySeconds: env.ANALYTICS_INGEST_EVERY_SECONDS,
      crmProvider: env.CRM_PROVIDER,
      crmMaxAttempts: env.CRM_MAX_ATTEMPTS,
    },
    calendar: {
      provider: env.CALENDAR_PROVIDER,
      google:
        env.CALENDAR_PROVIDER === "google" &&
        google.calendarId !== undefined &&
        google.clientId !== undefined &&
        google.clientSecret !== undefined &&
        google.refreshToken !== undefined
          ? {
              calendarId: google.calendarId,
              clientId: google.clientId,
              clientSecret: google.clientSecret,
              refreshToken: google.refreshToken,
            }
          : undefined,
    },
    secretValues: secretsFrom(env),
  };
}
