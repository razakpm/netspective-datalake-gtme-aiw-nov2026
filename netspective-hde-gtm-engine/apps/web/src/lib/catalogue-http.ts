// Browser-side HTTP helper for the offers, capabilities and claims screens (feature 005). A refusal carries
// stable codes from the API; a screen shows the plain message for the code, never the server's own text.

export class CatalogueApiError extends Error {
  constructor(
    readonly status: number,
    readonly codes: string[] = [],
  ) {
    super(`request failed (${status})`);
    this.name = "CatalogueApiError";
  }
}

const REASONS: Record<string, string> = {
  // Feature 012: pipeline, experiments and analytics.
  reason_invalid: "That reason is not accepted for this move.",
  same_stage: "The opportunity is already at that stage.",
  stage_unknown: "That stage is not known.",
  sql_not_met: "Qualified needs the SQL rule met and a qualified outcome first.",
  proposal_required: "Won needs the opportunity to have reached a proposal.",
  opportunity_closed: "A closed opportunity cannot move. Open a new one to re-engage.",
  open_opportunity_exists: "This account already has an open opportunity.",
  previous_invalid: "The earlier opportunity must be a closed one of this account.",
  outcome_not_allowed: "An outcome is recorded only when closing.",
  hypothesis_account_mismatch: "A hypothesis belongs to another account.",
  unknown_outcome: "That outcome could not be found on this opportunity.",
  evidence_not_buyer_confirmed: "That evidence is not a buyer-confirmed statement.",
  evidence_kind_unknown: "That kind of evidence is not known.",
  restricted_phrase: "That text uses a phrase that is not allowed. Reword it.",
  pass_bar_not_met: "Pass is not possible: a criterion is not met.",
  pass_bar_incomplete: "Pass is not possible: records needed to count a criterion are missing.",
  end_date_required: "Give a new end date to extend.",
  end_date_not_allowed: "An end date is only for extending.",
  reason_required_after_contact:
    "After the contact phase starts, a change needs a reason of at least 10 characters.",
  not_draft: "Only a draft experiment can be started.",
  not_decidable: "Only a running experiment can be decided.",
  experiment_decided: "A decided experiment cannot change.",
  experiment_key_exists: "An experiment with that key exists.",
  design_invalid: "The design is not valid.",
  pass_bar_invalid: "The pass bar is not valid.",
  unknown_account: "An account could not be found.",
  contact_not_in_account: "A contact does not belong to the account.",
  invalid_period: "Give a period that starts on or before it ends.",
  unknown_report: "That report was not found.",
  not_failed: "Only a failed push can be retried.",
  unknown_push: "That push was not found.",
  kpi_key_invalid: "That is not a KPI key.",
  // Feature 011: next best actions.
  action_not_open: "This action is no longer open. Refresh to see the current one.",
  snooze_too_far: "Snooze for at most 30 days.",
  snooze_in_past: "Choose a date after today.",
  snooze_date_required: "Choose a date to snooze until.",
  administrator_required: "Only an administrator can do this.",
  account_not_found: "That account was not found.",
  action_not_found: "That action was not found.",
  stale_version: "Someone else changed this. Reload and try again.",
  no_changes: "Nothing was changed.",
  invalid_transition: "That status move is not allowed from the current status.",
  version_superseded:
    "A later version has been approved, so this version can no longer change status.",
  placeholder_attributes: "Some details are still to be provided. Fill them in before approving.",
  limitation_unacknowledged:
    "A limitation has not been acknowledged yet. A service lead must acknowledge it first.",
  uncovered_restricted_phrase:
    "The public text uses restricted wording that no approved claim covers.",
  capacity_exhausted:
    "This offer is full for that period. Choose another period or raise the limit.",
  duplicate_booking: "A booking with that reference already exists for this offer.",
  invalid_booking_state: "Only a booked session can be changed.",
  booking_owned_by_workshop: "This booking belongs to a workshop. Change it from the workshop.",
  claim_needs_evidence: "Link valid evidence before approving. Omit the statement until then.",
  drafter_cannot_approve: "The person who drafted a claim cannot review it.",
  already_reviewed: "You have already reviewed this claim.",
  rejected: "This claim was rejected. Draft a new claim.",
  claim_closed: "This claim is already decided or withdrawn.",
  already_withdrawn: "That evidence is already withdrawn.",
  no_such_flag: "That rule does not flag this sentence.",
  reviewer_is_author: "A reviewer other than the author must be named.",
  reviewer_not_designated: "The reviewer must be a designated approver.",
  no_evidence_basis: "Record an evidence basis before approving this capability for public claims.",
  claim_not_approved: "An approved claim with valid evidence is required.",
  unknown_paid_type: "That paid engagement type does not exist.",
  invalid_weeks: "The minimum weeks cannot be greater than the maximum weeks.",
  score_out_of_range: "That score is outside the allowed scale.",
  already_decided: "That deliverable has already been decided.",
  limitation_exists: "A limitation with that key already exists.",
  criterion_exists: "A criterion with that key already exists.",
  contact_suppressed: "This contact or account is suppressed, so nothing can go to them.",
  no_communication_permission: "There is no permission to contact this person.",
  account_excluded: "This organisation is outside the ICP, so no offer is recommended.",
  fit_not_priority: "ICP fit is not strong enough for outreach yet.",
  offer_unavailable: "That offer is not available right now.",
  already_waiting: "This account is already on the wait-list for that offer.",
  already_closed: "That entry has already been closed.",
  request_closed: "That request has already been linked or closed.",
  business_email_required: "Give a business email address to link this request to a contact.",
  personal_email_not_business: "Give a business email address, not a personal one.",
  author_cannot_approve: "The author of a notice version cannot approve it.",
  already_approved: "That version is already approved.",
  rules_tests_failed: "The rule tests fail, so this rule set cannot be activated.",
  rules_invalid: "The rule set is not valid.",
  not_a_draft: "Only a draft can be activated.",
  // Feature 007 (workshop operations).
  request_not_linked: "Review the request and link it to an account and contact first.",
  offer_not_supported: "Only an Offer 1 or Offer 6 intake can become a workshop.",
  workshop_open: "This request already has an open workshop.",
  note_required: "Give a reason of at least three characters.",
  time_required: "Choose a date and time.",
  calendar_failed:
    "The calendar did not accept that time. Nothing was booked; you can book by hand.",
  contact_detail_not_accepted:
    "Give a name and a role only. Email addresses and phone numbers belong on a contact.",
  contact_not_at_account: "That contact does not belong to this account.",
  already_removed: "That participant has already been removed.",
  artifact_kind_not_allowed: "That kind of artifact is not accepted.",
  reference_or_content_required: "Give a reference or choose a text file.",
  binary_not_accepted:
    "Only text files can be kept, because nothing else can be checked. Record a reference instead.",
  content_too_large: "The file is too large.",
  guard_unavailable: "The file could not be checked, so it was not accepted.",
  storage_failed: "The file could not be stored. Please try again.",
  held_for_review: "This file is held for review.",
  artifact_already_decided: "That file has already been decided.",
  content_purged: "The held content has been purged, so it can only be discarded.",
  artifact_discarded: "That file was discarded.",
  file_deleted: "That file was deleted when its retention ended.",
  no_content: "Only a reference was recorded.",
  brief_already_reviewed: "That brief has already been reviewed.",
  too_many_delay_sources: "Choose the three biggest delay sources.",
  field_list_fixed: "The fields are the ten named in the intake.",
  findings_incomplete:
    "Something is still missing. See the list of what is needed before finalising.",
  findings_not_draft: "There is no draft to finalise.",
  findings_not_open: "Findings are recorded once the session has been held.",
  correction_reason_required: "These findings are finalised. Say why they are being corrected.",
  disclaimer_changed: "The disclaimer is fixed.",
  duration_stated: "The scope does not state how long anything takes.",
  price_stated: "Do not state a price, a fee or a budget.",
  guarantee_stated: "Do not state a guarantee.",
  sample_record_not_accepted: "Do not paste sample records or values.",
  ai_unavailable: "No suggestion is available. Carry on by hand.",
  output_not_ready: "This needs finalised findings and, to share or download, an approved page.",
  output_out_of_date: "The findings changed after this page was made. Make a new draft.",
  scope_section_missing: "The page needs both an in-scope and an out-of-scope section.",
  generated_section_changed: "That section comes from the findings and cannot be edited.",
  restricted_wording: "The page uses restricted wording that no approved claim covers.",
  over_one_page: "The page is too long. Shorten the summary, next step or scope lists.",
  render_failed: "The PDF could not be made. Please try again.",
  // Feature 008 (qualification and paid scope).
  workshop_not_ready: "A qualification can be opened once the workshop has been held.",
  qualification_exists: "This workshop already has a qualification.",
  use_confirm: "Use Confirm to confirm a fact. Recording saves a hypothesis or an unknown.",
  evidence_required: "Link at least one piece of evidence.",
  evidence_not_found: "That evidence is not on this qualification.",
  source_required: "Say where this came from: the workshop, a call or an email.",
  date_invalid: "That date is not allowed: it must fit the source and not be in the future.",
  buyer_statement_required:
    "Confirming this needs evidence of a statement by someone at the buyer organisation. Public pages and titles can only support a hypothesis.",
  name_required: "Type a name and a role. A title on a contact is not enough.",
  value_required: "Give the value this fact describes.",
  value_invalid: "That value does not fit this fact.",
  value_not_allowed: "An unknown fact has no value.",
  basis_required: "Say what this rests on.",
  change_reason_required: "Say why this is changing.",
  none_funding_path_only: "None applies to the funding path only.",
  problem_statement_not_found: "That problem statement is not on this qualification.",
  contact_not_found: "That contact does not exist.",
  note_incomplete:
    "A note needs its text, its source, its date, who said it and whether the buyer side said it.",
  evidence_ref_required: "Choose the evidence record.",
  hypothesis_not_found: "That hypothesis is not on this account.",
  finding_not_found: "That finding is not on this workshop.",
  not_sales_qualified:
    "This account is not sales-qualified yet. See the conditions that are unmet.",
  outcome_blocks: "The latest outcome is not qualified or defer, so no scope request can be made.",
  scope_request_open: "This qualification already has an open scope request.",
  not_supported: "The qualification no longer supports this request, so it cannot be revised.",
  withdrawn: "This request was withdrawn and is final.",
  engagement_type_mismatch: "That engagement type does not follow from this workshop's offer.",
  engagement_type_inactive: "That engagement type is not active.",
  engagement_type_unknown: "That engagement type does not exist.",
  sources_limit: "An Input Audit takes one or two sources.",
  use_case_limit: "An Input Audit takes exactly one use case.",
  environment_not_accepted:
    "Describe the environment by name or type only: no link, host or credential.",
  unknown_field: "That field is not part of a scope request.",
  staffing_stated: "Do not state staffing.",
  service_level_stated: "Do not state a service level.",
  warranty_stated: "Do not state a warranty.",
  reason_required: "Choose a reason.",
  notes_required: "Other needs notes.",
  reason_not_allowed: "A qualified outcome takes no reason.",
  revisit_date_invalid: "A revisit date must be in the future.",
  revisit_not_allowed: "A revisit date goes only with defer.",
  assessment_reviewed: "That draft was already reviewed.",
  assessment_out_of_date: "A fact changed after that draft was made. Ask for a new one.",
  dimension_not_proposed: "The draft did not propose that.",
  person_not_in_evidence:
    "The draft named a person who is not in the evidence or the notes, so it was rejected.",
  own_proposal: "A rule change is approved by someone other than the person who proposed it.",
  scoping_not_applicable: "A scoping-call target applies to Offer 6 workshops only.",
  rule_unknown_condition: "That rule names a condition that does not exist.",
  rule_offer_never: "Offer 5 can never be sales-qualified, so no rule can cover it.",
  rule_empty_conditions: "A rule needs at least one condition.",
  // Feature 009: content and campaigns.
  opportunity_source_invalid:
    "An opportunity needs a validated, current hypothesis or at least three approved, current signals of one type.",
  source_not_validated: "That hypothesis is not validated yet.",
  source_stale: "That source is no longer current.",
  cluster_too_small:
    "A signal cluster needs at least three approved, current signals of the same type.",
  signal_not_current: "One of those signals is not approved or no longer current.",
  icp_not_active: "That ICP is not active.",
  transition_not_allowed: "That status change is not allowed.",
  opportunity_retired: "That opportunity is retired.",
  fact_unsupported: "A fact must be chosen from the approved claims, word for word.",
  blocking_findings: "Resolve the blocking findings before approving.",
  restricted_claim_uncovered:
    "A restricted claim is not covered by an approved claim with evidence.",
  tracked_behaviour: "A personal line refers to what the recipient did online.",
  private_inference: "A personal line states a private inference about the recipient.",
  hypothesis_as_statement: "A hypothesis is stated as a fact; ask it as a question.",
  approver_is_author: "The author cannot approve their own work. Ask another approver.",
  approval_required: "These messages need an approval record before they can be queued.",
  not_approved: "That content version is not approved.",
  content_not_approved: "That content version is not approved.",
  sender_not_verified: "The sender identity is not verified yet.",
  sending_off: "Sending is switched off; messages wait in the queue.",
  jurisdiction_not_covered: "The recipient's country is not covered by the approved email policy.",
  lock_required: "Reload and try again.",
  phi_guard: "The text looks like it may contain patient information and was not accepted.",
  // Feature 010 (engagement and replies).
  reply_held:
    "This reply is held: it may contain patient information, so it is not shown or given to the assistant.",
  reply_empty: "This reply has no new text to classify.",
  reply_not_found: "That reply no longer exists.",
  reply_already_matched: "This reply is already linked to a message.",
  message_not_found: "That message was not found.",
  review_not_found: "There is no opt-out waiting for a decision on this reply.",
  review_decided: "This opt-out has already been decided.",
  sender_unknown: "The sender's address could not be read, so it cannot be suppressed from here.",
  human_required: "Only a person can do this.",
  draft_not_allowed:
    "A reply can be drafted only for a matched, readable reply that is interested, a question, not now or the wrong person.",
  draft_exists: "This reply already has an open draft.",
  draft_not_found: "That draft no longer exists.",
  draft_not_editable: "This draft has started sending or is finished.",
  contact_not_contactable: "This contact may no longer be contacted, so the reply was not sent.",
  extract_not_found: "That statement no longer exists.",
  extract_decided: "This statement has already been decided.",
  reply_unmatched: "Link the reply to a message first.",
  contact_erased: "This contact's details were erased.",
  secret_required: "Set a secret reference before enabling this source.",
  topic_required: "Set at least one topic before enabling this source.",
  forbidden: "You do not have permission to do that.",
  not_found: "That no longer exists.",
};

/** A message safe to show a person: a known reason, else a generic line for the status. */
export function describeCatalogueError(error: unknown): string {
  if (error instanceof CatalogueApiError) {
    const known = error.codes.map((c) => REASONS[c]).find(Boolean);
    if (known) return known;
    if (error.status === 403) return REASONS["forbidden"] as string;
    if (error.status === 404) return REASONS["not_found"] as string;
    if (error.status === 409)
      return "That change conflicts with the current state. Refresh and try again.";
    if (error.status === 400 || error.status === 422)
      return "Please check the details and try again.";
  }
  return "Something went wrong. Please try again.";
}

export const newKey = (): string => globalThis.crypto.randomUUID();

export async function call<T>(
  method: string,
  path: string,
  key?: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(key ? { "idempotency-key": key } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const problem = (await response.json().catch(() => ({}))) as { codes?: unknown };
    const codes = Array.isArray(problem.codes)
      ? problem.codes.filter((c): c is string => typeof c === "string")
      : [];
    throw new CatalogueApiError(response.status, codes);
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}
