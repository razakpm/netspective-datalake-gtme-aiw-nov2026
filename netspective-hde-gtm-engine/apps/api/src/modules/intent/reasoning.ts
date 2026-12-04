import {
  NextBestActionSchema,
  type IntentModelInput,
  type NextBestActionOutput,
} from "@gtm/ai-contracts";
import type { SqliteDatabase } from "@gtm/db";
import {
  guardValue,
  lintText,
  verifyChoice,
  type NbaAction,
  type Ref,
  type TargetKind,
} from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import type { PhiNotifier } from "../../platform/events/phi-notifier.js";
import { recordAudit } from "../audit/index.js";
import { currentPhraseList } from "../claims/index.js";
import { buildModelInput, type LlmGateway } from "../providers/index.js";

// One bounded call to the GTM Reasoning Agent (feature 011, research R-06, R-12; spec FR-013 to FR-015). Off
// unless `INTENT_AI` is on; its own cost cap; the gateway validates the shape; then `verifyChoice` (allowed set,
// listed target, supplied evidence), the PHI guard and feature 005's restricted-phrase checker run on the
// explanation. Any failure is audited with codes only and the caller uses the fixed fallback. Nothing the model
// says changes the allowed set.

export interface ReasoningDeps {
  db: SqliteDatabase;
  gateway: LlmGateway | null;
  enabled: boolean;
  capMicros: number;
  notifier?: PhiNotifier | undefined;
}

export interface ReasoningActor {
  userId: string | null;
  actorType: "human" | "ai" | "system";
  correlationId: string | null;
}

export type ReasoningResult =
  | {
      ok: true;
      output: NextBestActionOutput;
      invocation: { id: string; model: string; promptVersion: string };
    }
  | { ok: false; reason: string };

export async function chooseWithAssistant(
  d: ReasoningDeps,
  input: IntentModelInput,
  actor: ReasoningActor,
  now: () => Date,
): Promise<ReasoningResult> {
  if (!d.enabled || !d.gateway) return { ok: false, reason: "off" };
  const accountId = input.assessment.entityIds.accountId;
  const contextId = `intent:${accountId}:${uuidv7()}`;
  let result;
  try {
    result = await d.gateway.call({
      task: "synthesis",
      promptName: "gtm-reasoning",
      modelInput: buildModelInput({
        account: { name: "account", type: "account" },
        sources: [],
        signalObservations: [],
        intent: input,
        reference: { signalTypeKeys: [], categoryKeys: [], capabilityKeys: [] },
      }),
      contextType: "other",
      contextId,
      accountId,
      runCapMicros: d.capMicros,
      accountRemaining: () => Number.MAX_SAFE_INTEGER,
      actor: { id: actor.userId, type: actor.actorType },
      correlationId: actor.correlationId,
    });
  } catch {
    return refuse(d, actor, accountId, "provider_error", now);
  }
  if (!result.ok) return refuse(d, actor, accountId, result.code, now);

  const parsed = NextBestActionSchema.safeParse(result.data);
  if (!parsed.success) return refuse(d, actor, accountId, "invalid_output", now);
  const output = parsed.data;
  if (
    output.entityIds.accountId !== accountId ||
    output.entityIds.assessmentId !== input.assessmentId
  ) {
    return refuse(d, actor, accountId, "wrong_entity", now);
  }
  const verdict = verifyChoice(
    {
      action: output.action as NbaAction,
      target: output.target as { kind: TargetKind; id: string },
      alternatives: output.alternatives.map((a) => ({ action: a.action as NbaAction })),
      evidenceRefs: output.evidenceRefs as Ref[],
    },
    input.allowed as NbaAction[],
    input.evidence.map((e) => ({ kind: e.kind, id: e.id }) as Ref),
    input.targets as { kind: TargetKind; id: string }[],
  );
  if (!verdict.ok) return refuse(d, actor, accountId, verdict.code, now);

  const texts = {
    ...output.why,
    ...Object.fromEntries(output.alternatives.map((a, i) => [`alternative_${i}`, a.reason])),
  };
  const phi = guardValue(texts);
  if (phi.decision !== "allow") {
    d.db.transaction((tx) =>
      d.notifier?.notify(tx, {
        entryPoint: "intent.reasoning",
        action: "reject",
        ruleIds: phi.rule_ids,
        correlationId: actor.correlationId,
      }),
    );
    return refuse(d, actor, accountId, "phi_guard", now, phi.rule_ids);
  }
  const list = currentPhraseList(d.db.raw);
  const claims = Object.values(texts).flatMap((t) => lintText(t, { rules: list.rules }));
  if (claims.length > 0) {
    return refuse(
      d,
      actor,
      accountId,
      "restricted_claim",
      now,
      claims.map((c) => c.rule),
    );
  }

  const row = d.db.raw
    .prepare(
      `SELECT i.id, i.model, p.version AS prompt_version
       FROM ai_invocation i JOIN prompt_version p ON p.id = i.prompt_version_id
       WHERE i.context_id = ? ORDER BY i.rowid DESC LIMIT 1`,
    )
    .get(contextId) as { id: string; model: string; prompt_version: string };
  return {
    ok: true,
    output,
    invocation: { id: row.id, model: row.model, promptVersion: row.prompt_version },
  };
}

/** An assistant output that cannot be used: audited (codes only), then the caller falls back. */
function refuse(
  d: ReasoningDeps,
  actor: ReasoningActor,
  accountId: string,
  code: string,
  now: () => Date,
  ruleIds: string[] = [],
): ReasoningResult {
  d.db.transaction((tx) =>
    recordAudit(
      tx,
      {
        actorId: actor.userId,
        actorType: actor.actorType,
        action: "intent.assistant",
        entityType: "account",
        entityId: accountId,
        outcome: "denied",
        after: { codes: [code], rule_ids: ruleIds },
        correlationId: actor.correlationId,
      },
      now,
    ),
  );
  return { ok: false, reason: code };
}
