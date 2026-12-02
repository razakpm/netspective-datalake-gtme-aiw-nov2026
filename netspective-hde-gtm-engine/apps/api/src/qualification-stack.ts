import type { SqliteDatabase } from "@gtm/db";
import { localDateOf } from "@gtm/domain";
import type { AppConfig } from "./config/index.js";
import {
  EvaluationService,
  EvidenceService,
  FactService,
  OutcomeService,
  QualificationReader,
  type FundingSignals,
  QualificationService,
  RuleService,
  ScopingService,
} from "./modules/qualification/index.js";
import { AssistantService } from "./modules/qualification/assistant.js";
import { currentEvidence } from "./modules/signals/index.js";
import { ScopeRequestService } from "./modules/opportunities/index.js";
import type { LlmGateway } from "./modules/providers/index.js";

// Composition of the qualification and opportunities stack (feature 008). The assistant is off by default
// (QUALIFICATION_AI); every other function works without it. This feature adds no provider and no secret.

export interface QualificationStackOptions {
  db: SqliteDatabase;
  config: AppConfig;
  gateway: LlmGateway;
  /** The account's monthly model allowance, read the same way research reads it. */
  accountRemaining: (accountId: string) => number;
  /** Overrides QUALIFICATION_AI (tests). */
  ai?: boolean;
  /** Overrides the per-call cap (tests). */
  capMicros?: number;
  /** Funding signals shown as context only (feature 003); defaults to none. */
  fundingSignals?: FundingSignals;
}

export function buildQualificationStack(o: QualificationStackOptions) {
  const timeZone = o.config.catalogue.businessTimeZone;
  const today = (at: Date) => localDateOf(at, timeZone);
  const evaluations = new EvaluationService();
  const qualifications = new QualificationService(o.db, evaluations);
  const evidence = new EvidenceService(o.db, today);
  const facts = new FactService(o.db, evaluations, today);
  const reader = new QualificationReader(
    o.db,
    evaluations,
    o.fundingSignals ??
      ((tx, accountId, now) =>
        currentEvidence(tx, accountId, now)
          .filter((s) => s.category === "funding" || s.fundingClass !== "none")
          .map((s) => ({ signalId: s.id, summary: s.observation.slice(0, 200) }))),
  );
  const rules = new RuleService(o.db);
  const outcomes = new OutcomeService(o.db, evaluations, today);
  const scoping = new ScopingService(
    o.db,
    {
      targetBusinessDays: o.config.qualification.scopingTargetBusinessDays,
      approachingDays: o.config.qualification.scopingApproachingDays,
    },
    today,
  );
  const scopeRequests = new ScopeRequestService(o.db, evaluations);
  const aiOn = o.ai ?? o.config.qualification.ai;
  const assistant = new AssistantService(
    o.db,
    {
      gateway: o.gateway,
      enabled: aiOn,
      capMicros: o.capMicros ?? o.config.qualification.aiCapMicros,
      accountRemaining: o.accountRemaining,
    },
    evaluations,
    facts,
    today,
    o.config.qualification.notesMax,
  );
  return {
    evaluations,
    qualifications,
    evidence,
    facts,
    reader,
    rules,
    outcomes,
    scoping,
    scopeRequests,
    assistant,
  };
}

export type QualificationStack = ReturnType<typeof buildQualificationStack>;
