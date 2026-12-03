import type { SqliteDatabase } from "@gtm/db";
import type { AppConfig } from "./config/index.js";
import { AssetService, ContentAssistant, OpportunityService } from "./modules/content/index.js";
import type { LlmGateway } from "./modules/providers/index.js";

// Composition of the content stack (feature 009). The assistant is off by default (CONTENT_AI); every other
// function works without it. Extended by each later task rather than composed a second time.

export interface ContentStackOptions {
  db: SqliteDatabase;
  config: AppConfig;
  gateway: LlmGateway;
  /** The account's monthly model allowance, read the same way research reads it. */
  accountRemaining?: (accountId: string) => number;
  /** Overrides CONTENT_AI (tests). */
  ai?: boolean;
  capMicros?: number;
}

export function buildContentStack(o: ContentStackOptions) {
  const opportunities = new OpportunityService(o.db, {
    businessTimeZone: o.config.catalogue.businessTimeZone,
  });
  const assets = new AssetService(o.db, opportunities);
  const assistant = new ContentAssistant(
    o.db,
    {
      gateway: o.gateway,
      enabled: o.ai ?? o.config.content.ai,
      capMicros: o.capMicros ?? o.config.content.aiCapMicros,
      accountRemaining: o.accountRemaining,
    },
    assets,
  );
  return { opportunities, assets, assistant };
}

export type ContentStack = ReturnType<typeof buildContentStack>;
