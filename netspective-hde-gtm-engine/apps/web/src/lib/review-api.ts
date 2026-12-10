import { call, newKey } from "./catalogue-http.js";

// The shared review queue (feature 002 T099): merge candidates and contact conflicts, over
// specs/002-accounts-contacts-icp/contracts/review.openapi.yaml. A merge is never automatic; every decision
// needs a reason.

export interface ReviewSubject {
  id: string;
  name?: string;
  orgType?: string;
  geography?: string;
  staffedBedCount?: number | null;
  domains?: { domain: string }[];
  aliases?: { alias: string }[];
}
export interface ReviewItem {
  id: string;
  kind: "merge_candidate" | "contact_conflict";
  state: "open" | "merged" | "rejected" | "accepted";
  reasonCodes: string[];
  score: number | null;
  subjectA: ReviewSubject;
  subjectB: ReviewSubject | null;
  proposedValues: null | {
    accountId?: string;
    title?: string | null;
    department?: string | null;
  };
  proposedAt: string;
}
export type Decision = "merge" | "accept" | "reject";

export interface ReviewApi {
  open(): Promise<{ items: ReviewItem[] }>;
  item(id: string): Promise<ReviewItem>;
  decide(
    id: string,
    decision: Decision,
    reason: string,
    merge?: { survivorId: string; fieldChoices: Record<string, "a" | "b"> },
  ): Promise<ReviewItem>;
}

export const browserReviewApi: ReviewApi = {
  open: () => call("GET", "/review-items?state=open"),
  item: (id) => call("GET", `/review-items/${encodeURIComponent(id)}`),
  decide: (id, decision, reason, merge) =>
    call("POST", `/review-items/${encodeURIComponent(id)}/decision`, newKey(), {
      decision,
      reason,
      ...(merge ?? {}),
    }),
};

/** Scalar fields that differ between the two accounts and so need a reviewer's choice before a merge. */
export function differingFields(
  a: ReviewSubject,
  b: ReviewSubject,
): ("org_type" | "geography" | "staffed_bed_count")[] {
  const out: ("org_type" | "geography" | "staffed_bed_count")[] = [];
  if ((a.orgType ?? null) !== (b.orgType ?? null)) out.push("org_type");
  if ((a.geography ?? null) !== (b.geography ?? null)) out.push("geography");
  if ((a.staffedBedCount ?? null) !== (b.staffedBedCount ?? null)) out.push("staffed_bed_count");
  return out;
}
