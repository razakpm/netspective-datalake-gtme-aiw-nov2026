// Approval reasons and cover (feature 009, research R-10). Pure. An empty list means no approval is needed;
// otherwise a person holding campaigns.approve who is not the author approves the exact message versions.

export const APPROVAL_RULE_VERSION = "approval-rules-1";
export type ApprovalReason =
  | "first_time_campaign"
  | "high_value_personalised"
  | "case_study_evidence"
  | "uncertain_hypothesis";

export interface ApprovalContext {
  campaignKind: "first_time" | "repeat";
  /** The message carries persona or account personal lines. */
  personalised: boolean;
  /** The recipient's account has strong ICP fit (hypothesis; configurable). */
  strongFit: boolean;
  /** The account is named in the message. */
  accountNamed: boolean;
  /** A statement relies on an internal case-study claim. */
  caseStudyClaim: boolean;
  /** The recipient's reason rests on a hypothesis that is not validated. */
  uncertainHypothesis: boolean;
}

export function approvalReasons(c: ApprovalContext): ApprovalReason[] {
  const reasons: ApprovalReason[] = [];
  if (c.campaignKind === "first_time") reasons.push("first_time_campaign");
  if ((c.personalised && c.strongFit) || c.accountNamed) reasons.push("high_value_personalised");
  if (c.caseStudyClaim) reasons.push("case_study_evidence");
  if (c.uncertainHypothesis) reasons.push("uncertain_hypothesis");
  return reasons;
}

export type CoverState = "not_needed" | "covered" | "missing" | "stale";

/** Whether an approval covers this exact message version. */
export function coverState(m: {
  needsApproval: boolean;
  messageHash: string;
  /** The approve links that name this message, with the hash approved. */
  approvedHashes: readonly string[];
  contentStillApproved: boolean;
}): CoverState {
  if (!m.needsApproval) return "not_needed";
  if (m.approvedHashes.length === 0) return "missing";
  if (!m.approvedHashes.includes(m.messageHash) || !m.contentStillApproved) return "stale";
  return "covered";
}
