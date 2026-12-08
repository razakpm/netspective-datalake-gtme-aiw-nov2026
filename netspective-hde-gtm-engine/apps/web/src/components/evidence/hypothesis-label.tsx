import { Badge } from "../ui/badge.js";

// Labels a hypothesis, source target, threshold or rule-set value as hypothesis, measured or replaced, with its
// source and review time (feature 013, FR-009). Until a value is measured it is a hypothesis, never a fact.

export type TargetStatus = "hypothesis" | "measured" | "replaced";

export function HypothesisLabel({
  status,
  source,
  reviewedAt,
  provided = true,
}: {
  status: TargetStatus;
  source?: string | null;
  reviewedAt?: string | null;
  /** False when no value exists yet: the label reads "to be provided". */
  provided?: boolean;
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-sm">
      <Badge
        tone={status === "hypothesis" ? "evidence-ai" : "evidence-observed"}
        aria-label={`Target status: ${status}`}
      >
        {provided ? status : "to be provided"}
      </Badge>
      {provided ? (
        <span className="text-text-muted">
          Source: {source ?? "not recorded"},{" "}
          {reviewedAt ? `reviewed ${reviewedAt}` : "not yet reviewed"}
        </span>
      ) : null}
    </span>
  );
}
