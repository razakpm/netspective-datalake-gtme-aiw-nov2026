import type { SqliteDatabase } from "@gtm/db";
import { v7 as uuidv7 } from "uuid";
import type { CatalogueActor } from "../../platform/catalogue.js";
import { currentClassification, getAccount } from "../accounts/index.js";
import type { LlmGateway, ModelInput } from "../providers/index.js";

// One bounded model call for a qualification (feature 008, research R-07; constitution X, XI): off unless
// configured, checked against the per-call cap and the account's monthly allowance, validated against its
// schema by the gateway and recorded in `ai_invocation` with no text. A failure is a plain notice and a
// code; a draft that does not fit the schema (for instance one that says "confirmed") is rejected whole.

export interface ModelDeps {
  gateway: LlmGateway;
  /** Off by default. */
  enabled: boolean;
  capMicros: number;
  /** What is left of the account's monthly allowance. */
  accountRemaining: (accountId: string) => number;
}

export interface Invocation {
  id: string;
  model: string;
  promptVersion: string;
  schemaVersion: string;
}

export type ModelCall<T> =
  { ok: true; data: T; invocation: Invocation } | { ok: false; code: string; notice: string };

const NOTICES = {
  off: "The assistant is switched off.",
  budget_refused: "The assistant was not called: the cost cap would be exceeded.",
  invalid_output: "The assistant's answer did not fit the expected shape and was rejected.",
  provider_error: "The assistant is not available.",
  prompt_retired: "The assistant prompt is not approved.",
  phi_blocked: "The assistant was not called: the text did not pass the data check.",
} as const;

export async function callModel<T>(
  db: SqliteDatabase,
  d: ModelDeps,
  actor: CatalogueActor,
  call: {
    accountId: string;
    contextId: string;
    input: (account: ModelInput["account"]) => ModelInput;
  },
): Promise<ModelCall<T>> {
  if (!d.enabled) return { ok: false, code: "off", notice: NOTICES.off };
  const account = {
    name: getAccount(db.raw, call.accountId)?.name ?? "the account",
    type: currentClassification(db.raw, call.accountId).orgType,
  };
  // One context per call, so the cap is a cap on this call.
  const contextId = `${call.contextId}:${uuidv7()}`;
  const result = await d.gateway.call({
    task: "synthesis",
    promptName: "qualification-assessment",
    modelInput: call.input(account),
    contextType: "other",
    contextId,
    accountId: call.accountId,
    runCapMicros: d.capMicros,
    accountRemaining: () => d.accountRemaining(call.accountId),
    actor: { id: actor.userId, type: actor.actorType },
    correlationId: actor.correlationId,
  });
  if (!result.ok) return { ok: false, code: result.code, notice: NOTICES[result.code] };
  const row = db.raw
    .prepare(
      `SELECT i.id, i.model, i.schema_version, p.version AS prompt_version
       FROM ai_invocation i JOIN prompt_version p ON p.id = i.prompt_version_id
       WHERE i.context_id = ? ORDER BY i.rowid DESC LIMIT 1`,
    )
    .get(contextId) as {
    id: string;
    model: string;
    schema_version: string;
    prompt_version: string;
  };
  return {
    ok: true,
    data: result.data as T,
    invocation: {
      id: row.id,
      model: row.model,
      promptVersion: row.prompt_version,
      schemaVersion: row.schema_version,
    },
  };
}
