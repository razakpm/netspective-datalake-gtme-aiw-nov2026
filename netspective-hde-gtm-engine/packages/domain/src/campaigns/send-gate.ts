import type { SkipCode } from "../events/feature009.js";
import type { CoverState } from "./approval.js";
import type { EligibilityResult } from "./eligibility.js";

// The pre-send gate (feature 009, research R-14). Pure and ordered: the message is still queued; the
// approval covers it (or none is needed); the content version is still approved and its claims usable;
// eligibility at send time; the sender identity verified; the jurisdiction covered; sending switched on.
// A failure either skips the message (final) or holds it in the queue (conditions that can clear).

export interface SendGateState {
  messageState: string;
  cover: CoverState;
  contentApproved: boolean;
  claimsUsable: boolean;
  eligibility: Pick<EligibilityResult, "eligible" | "reasons">;
  identityVerified: boolean;
  jurisdictionCovered: boolean;
  sendingOn: boolean;
}

export type GateResult =
  | { ok: true }
  | { ok: false; action: "skip"; code: SkipCode }
  | { ok: false; action: "hold"; code: "sender_not_verified" | "sending_off" }
  | { ok: false; action: "ignore"; code: "not_queued" };

export function sendGate(s: SendGateState): GateResult {
  if (s.messageState !== "queued") return { ok: false, action: "ignore", code: "not_queued" };
  if (s.cover === "missing") return { ok: false, action: "skip", code: "approval_missing" };
  if (s.cover === "stale") return { ok: false, action: "skip", code: "approval_stale" };
  if (!s.contentApproved) return { ok: false, action: "skip", code: "content_not_approved" };
  if (!s.claimsUsable) return { ok: false, action: "skip", code: "claim_not_usable" };
  if (!s.eligibility.eligible)
    return { ok: false, action: "skip", code: s.eligibility.reasons[0]! };
  if (!s.identityVerified) return { ok: false, action: "hold", code: "sender_not_verified" };
  if (!s.jurisdictionCovered)
    return { ok: false, action: "skip", code: "jurisdiction_not_covered" };
  if (!s.sendingOn) return { ok: false, action: "hold", code: "sending_off" };
  return { ok: true };
}
