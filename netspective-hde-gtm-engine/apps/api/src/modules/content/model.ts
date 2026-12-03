import type { SqliteDatabase } from "@gtm/db";
import { v7 as uuidv7 } from "uuid";
import type { CatalogueActor } from "../../platform/catalogue.js";
import type { LlmGateway, ModelInput } from "../providers/index.js";

// One bounded model call for the content assistant (feature 009, research R-06; constitution X, XI): off
// unless configured, checked against its own cost cap, validated against its schema by the gateway, and
// recorded in `ai_invocation` with no text. A failure is a plain notice and a code.

export interface ContentModelDeps {
  gateway: LlmGateway;
  enabled: boolean;
  capMicros: number;
  accountRemaining?: ((accountId: string) => number) | undefined;
}

export interface Invocation {
  id: string;
  model: string;
  promptVersion: string;
  schemaVersion: string;
}

export type ModelCall<T> =
  { ok: true; data: T; invocation: Invocation } | { ok: false; code: string; notice: string };

const NOTICES: Record<string, string> = {
  off: "The content assistant is switched off. Write the content by hand.",
  budget_refused: "The assistant was not called: the cost cap would be exceeded.",
  invalid_output: "The assistant's answer did not fit the expected shape and was rejected.",
  provider_error: "The assistant is not available.",
  prompt_retired: "The assistant prompt is not approved.",
  phi_blocked: "The assistant was not called: the text did not pass the data check.",
};

export async function callContentModel<T>(
  db: SqliteDatabase,
  d: ContentModelDeps,
  actor: CatalogueActor,
  call: {
    promptName: "content-draft" | "claim-review";
    contextId: string;
    input: ModelInput;
  },
): Promise<ModelCall<T>> {
  if (!d.enabled) return { ok: false, code: "off", notice: NOTICES["off"]! };
  const contextId = `${call.contextId}:${uuidv7()}`;
  const result = await d.gateway.call({
    task: "synthesis",
    promptName: call.promptName,
    modelInput: call.input,
    contextType: "other",
    contextId,
    runCapMicros: d.capMicros,
    accountRemaining: () => Number.MAX_SAFE_INTEGER,
    actor: { id: actor.userId, type: actor.actorType },
    correlationId: actor.correlationId,
  });
  if (!result.ok) {
    return {
      ok: false,
      code: result.code,
      notice: NOTICES[result.code] ?? NOTICES["provider_error"]!,
    };
  }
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
