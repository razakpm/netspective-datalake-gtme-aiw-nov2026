import {
  BACKWARD_REASONS,
  FORWARD_REASONS,
  closingReasons,
  isClosingStage,
  isStage,
  stageIndex,
  type Stage,
} from "./stages.js";

// Who may move an opportunity manually, and where (FR-004, FR-005, FR-009, research R-03). Pure. The caller
// checks the `opportunities.edit` right; this decides the move.

export interface MoveActor {
  type: "human" | "ai" | "system";
}
export interface MoveFacts {
  /** Feature 008's SQL rule is met for the account's offer. */
  sqlMet: boolean;
  /** The latest qualification outcome: qualified, not_qualified, defer or none. */
  latestOutcome: string | null;
  /** The reason the person gave, if any. */
  reasonCode: string | null;
}

export type MoveRefusal =
  | "human_required"
  | "stage_unknown"
  | "opportunity_closed"
  | "same_stage"
  | "reason_required"
  | "reason_invalid"
  | "sql_not_met"
  | "proposal_required";
export type MoveDecision =
  { ok: true; kind: "forward" | "backward" | "close" } | { ok: false; code: MoveRefusal };

const refuse = (code: MoveRefusal): MoveDecision => ({ ok: false, code });

export function canMove(from: Stage, to: Stage, facts: MoveFacts, actor: MoveActor): MoveDecision {
  if (actor.type !== "human") return refuse("human_required");
  if (!isStage(from) || !isStage(to)) return refuse("stage_unknown");
  if (isClosingStage(from)) return refuse("opportunity_closed");
  if (from === to) return refuse("same_stage");

  const closing = isClosingStage(to);
  const kind = closing ? "close" : stageIndex(to) > stageIndex(from) ? "forward" : "backward";
  const allowed: readonly string[] = closing
    ? closingReasons(to)
    : kind === "forward"
      ? FORWARD_REASONS
      : BACKWARD_REASONS;
  if (facts.reasonCode === null || facts.reasonCode === "") return refuse("reason_required");
  if (!allowed.includes(facts.reasonCode)) return refuse("reason_invalid");

  if (to === "won" && from !== "proposal") return refuse("proposal_required");
  if (to === "qualified" && !(facts.sqlMet && facts.latestOutcome === "qualified")) {
    return refuse("sql_not_met");
  }
  return { ok: true, kind };
}
