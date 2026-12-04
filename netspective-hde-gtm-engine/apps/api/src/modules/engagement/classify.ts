import type { ReplyModelInput } from "@gtm/ai-contracts";
import type { SqliteDatabase } from "@gtm/db";
import { v7 as uuidv7 } from "uuid";
import type { CatalogueActor } from "../../platform/catalogue.js";
import { buildModelInput, type LlmGateway } from "../providers/index.js";

// One bounded call to the Reply Agent (feature 010, research R-11, R-12; constitution X, XI): off unless
// `REPLY_AI` is on, checked against its own cost cap, validated against its schema by the gateway, and recorded
// in `ai_invocation` with no text. The model is given only the reply id and the reply's new text (and, for a
// draft, the usable claims). A failure is a plain notice and a code; nothing is stored from it.

export interface ReplyModelDeps {
  gateway: LlmGateway | null;
  enabled: boolean;
  capMicros: number;
}

export interface ReplyInvocation {
  id: string;
  model: string;
  promptVersion: string;
}

export type ReplyModelCall<T> =
  { ok: true; data: T; invocation: ReplyInvocation } | { ok: false; code: string; notice: string };

const NOTICES: Record<string, string> = {
  off: "The reply assistant is switched off. Classify or answer the reply by hand.",
  budget_refused: "The assistant was not called: the cost cap would be exceeded.",
  invalid_output: "The assistant's answer did not fit the expected shape and was rejected.",
  provider_error: "The assistant is not available.",
  prompt_retired: "The assistant prompt is not approved.",
  phi_blocked: "The assistant was not called: the text did not pass the data check.",
};

export async function callReplyModel<T>(
  db: SqliteDatabase,
  d: ReplyModelDeps,
  actor: CatalogueActor,
  call: {
    promptName: "reply-classification" | "reply-draft";
    contextId: string;
    input: ReplyModelInput;
    claims?: { id: string; text: string }[];
  },
): Promise<ReplyModelCall<T>> {
  if (!d.enabled || !d.gateway) return { ok: false, code: "off", notice: NOTICES["off"]! };
  const contextId = `${call.contextId}:${uuidv7()}`;
  const result = await d.gateway.call({
    task: call.promptName === "reply-classification" ? "extraction" : "synthesis",
    promptName: call.promptName,
    modelInput: buildModelInput({
      account: { name: "reply", type: "reply" },
      sources: [],
      signalObservations: [],
      reply: call.input,
      ...(call.claims ? { replyClaims: call.claims } : {}),
      reference: { signalTypeKeys: [], categoryKeys: [], capabilityKeys: [] },
    }),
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
      `SELECT i.id, i.model, p.version AS prompt_version
       FROM ai_invocation i JOIN prompt_version p ON p.id = i.prompt_version_id
       WHERE i.context_id = ? ORDER BY i.rowid DESC LIMIT 1`,
    )
    .get(contextId) as { id: string; model: string; prompt_version: string };
  return {
    ok: true,
    data: result.data as T,
    invocation: { id: row.id, model: row.model, promptVersion: row.prompt_version },
  };
}
