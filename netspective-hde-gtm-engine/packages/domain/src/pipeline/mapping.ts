import type { OpenStage } from "./stages.js";

// The event-to-stage mapping `pipeline-stages-1` (FR-003, research R-02), a labelled hypothesis (open question
// #61). Pure: given an event type and a few facts read from its payload and the owning modules, it returns the
// stages the event reaches, lowest first. The watcher resolves the account and applies `advance`.

export const PIPELINE_MAPPING_VERSION = "pipeline-stages-1";

/** First-party engagement kinds that show a buyer is engaged (a reply, a form, an attendance). */
const ENGAGED_KINDS: ReadonlySet<string> = new Set([
  "replied",
  "form_submitted",
  "intake_submitted",
  "attended",
]);
const MATCHED_FIT: ReadonlySet<string> = new Set(["strong", "possible"]);

export interface EventFacts {
  /** `icp.fit_assessed`: the fit status in the payload. */
  fit?: string;
  /** `message.replied`: the reply was matched to an account. */
  accountMatched?: boolean;
  /** `engagement.recorded`: the engagement kind. */
  engagementKind?: string;
  /** `qualification.updated`: the SQL rule is met and the latest outcome is "qualified", read from qualification. */
  qualified?: boolean;
}

type Rule = (f: EventFacts) => readonly OpenStage[];
const RULES: Readonly<Record<string, Rule>> = {
  "account.created": () => ["target_identified"],
  "account.researched": () => ["researched"],
  "icp.fit_assessed": (f) => (f.fit !== undefined && MATCHED_FIT.has(f.fit) ? ["icp_matched"] : []),
  "hypothesis.created": () => ["hypothesis_formed"],
  "message.replied": (f) => (f.accountMatched ? ["engaged"] : []),
  "engagement.recorded": (f) =>
    f.engagementKind !== undefined && ENGAGED_KINDS.has(f.engagementKind) ? ["engaged"] : [],
  // A download is first-party engagement and an offer request (spec FR-003).
  "lead_magnet.downloaded": () => ["engaged", "offer_requested"],
  "offer.requested": () => ["offer_requested"],
  "workshop.booked": () => ["session_booked"],
  "workshop.held": () => ["session_held"],
  "problem.validated": () => ["problem_validated"],
  "qualification.updated": (f) => (f.qualified ? ["qualified"] : []),
  "scope.requested": () => ["scoping"],
  "scoping_call.recorded": () => ["scoping"],
};

/** The event types the watcher reads for stage changes. */
export const MAPPED_EVENT_TYPES: readonly string[] = Object.keys(RULES);

export function targetStagesFor(type: string, facts: EventFacts = {}): readonly OpenStage[] {
  return RULES[type]?.(facts) ?? [];
}
