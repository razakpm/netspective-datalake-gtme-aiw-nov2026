import type { NbaAction, Ref, TargetKind } from "./actions.js";
import { ACTION_SPECS } from "./actions.js";

// Checks the assistant's choice against the allowed set and the supplied evidence (spec FR-013, research
// R-06). Pure. The claims and PHI checks on the explanation run in the API, beside this.

export type VerifyCode =
  "action_not_allowed" | "alternative_not_allowed" | "unknown_target" | "unknown_evidence";

export interface ChoiceToVerify {
  action: NbaAction;
  target: { kind: TargetKind; id: string };
  alternatives: { action: NbaAction }[];
  evidenceRefs: Ref[];
}

export function verifyChoice(
  output: ChoiceToVerify,
  allowed: readonly NbaAction[],
  suppliedRefs: readonly Ref[],
  targets: readonly { kind: TargetKind; id: string }[],
): { ok: true } | { ok: false; code: VerifyCode } {
  if (!allowed.includes(output.action)) return { ok: false, code: "action_not_allowed" };
  if (output.alternatives.some((a) => !allowed.includes(a.action) || a.action === output.action)) {
    return { ok: false, code: "alternative_not_allowed" };
  }
  const kind = ACTION_SPECS[output.action].targetKind;
  const targetOk =
    targets.some((t) => t.kind === output.target.kind && t.id === output.target.id) &&
    (output.target.kind === kind || output.target.kind === "account");
  if (!targetOk) return { ok: false, code: "unknown_target" };
  const supplied = new Set(suppliedRefs.map((r) => `${r.kind}:${r.id}`));
  if (
    output.evidenceRefs.length === 0 ||
    output.evidenceRefs.some((r) => !supplied.has(`${r.kind}:${r.id}`))
  ) {
    return { ok: false, code: "unknown_evidence" };
  }
  return { ok: true };
}
