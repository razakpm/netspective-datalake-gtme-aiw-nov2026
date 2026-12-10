import { fields, mergeFields, type ClassificationRegistry } from "@gtm/domain";

// Data classification of every stored column (spec FR-015, task T072). Add an entry here in the same
// change as any new column; packages/db/test/classification.test.ts fails the build otherwise.
//   som = sensitive_operational_metadata, bc = business_contact, cc = confidential_commercial.

const som = (names: string) => fields("sensitive_operational_metadata", names);
const bc = (names: string) => fields("business_contact", names);
const cc = (names: string) => fields("confidential_commercial", names);

export const COLUMN_CLASSIFICATION: ClassificationRegistry = {
  schema_migration: som("name, checksum, applied_at"),
  audit_event: som(
    "id, occurred_at, actor_id, actor_type, action, entity_type, entity_id, outcome, before_summary, after_summary, correlation_id, prev_hash, row_hash",
  ),
  audit_retention_window: som("start_at, end_at"),
  ai_invocation_retention_window: som("before_at"),
  outbox_event: som(
    "id, type, schema_version, occurred_at, actor_id, actor_type, correlation_id, causation_id, idempotency_key, payload, provenance, dispatched_at",
  ),
  phi_guard_decision: som(
    "id, occurred_at, entry_point, decision, rule_ids, guard_version, correlation_id, entity_ref",
  ),
  user: mergeFields(
    bc("email, display_name"),
    som("id, status, idp_subject, invited_by, last_sign_in_at, created_at"),
  ),
  invitation: som("id, user_id, expires_at, status, invited_by, created_at"),
  role: som("id, key, name, description"),
  permission: som("key, description"),
  role_permission: som("role_id, permission_key"),
  user_role: som("user_id, role_id, assigned_by, assigned_at"),
  // The stored response of a user call can hold an email address.
  idempotency_record: mergeFields(
    som(
      "id, actor_id, route, idempotency_key, request_hash, response_status, created_at, expires_at",
    ),
    bc("response_body"),
  ),
  // content_encrypted is the one column that may temporarily hold suspected-prohibited material: it is
  // encrypted at the application layer, time-limited and readable only through quarantine.review.
  quarantine_item: mergeFields(
    cc("content_encrypted"),
    som(
      "id, entry_point, reason_rule_ids, guard_version, content_sha256, status, created_at, held_until, decided_by, decided_at, decision_reason, released_consumed_at",
    ),
  ),
  job: som(
    "id, queue, idempotency_key, payload, state, attempts, max_attempts, next_run_at, scheduled_by, last_error, correlation_id, created_at, updated_at, finished_at",
  ),
  quarantine_access: som("id, item_id, actor_id, accessed_at, purpose"),

  // Feature 002 (accounts, contacts, ICP). Contact personal fields are business_contact data.
  account: mergeFields(
    cc("name, name_normalised, geography, notes"),
    som("id, merged_into, created_by, created_at, updated_at, country"),
  ),
  account_alias: mergeFields(
    cc("alias, alias_normalised"),
    som("id, account_id, current_until, source, created_at"),
  ),
  account_domain: mergeFields(cc("domain"), som("id, account_id, is_shared, created_at")),
  account_classification: mergeFields(
    cc("org_type, staffed_bed_count"),
    som("id, account_id, recorded_by, recorded_at"),
  ),
  contact: mergeFields(
    bc("full_name, business_email, profile_url"),
    som("id, email_hash, erased_at, created_at, updated_at"),
  ),
  contact_source: mergeFields(
    bc("documented_origin"),
    som("id, contact_id, source, basis, recorded_by, recorded_at"),
  ),
  stakeholder_role: som("key, label, sort"),
  evidence_reference: mergeFields(
    cc("what, where_ref"),
    som("id, account_id, contact_id, topic, observed_at, recorded_by, recorded_at, status"),
  ),
  account_contact_relationship: mergeFields(
    bc("title_stated, department"),
    som(
      "id, account_id, contact_id, role_inferred, role_confirmed, authority_status, started_at, ended_at, end_reason",
    ),
  ),
  relationship_evidence: som("relationship_id, evidence_id, purpose, linked_by, linked_at"),
  icp_definition: mergeFields(
    cc("rules"),
    som(
      "id, icp, version, state, status_label, created_by, created_at, activated_by, activated_at",
    ),
  ),
  icp_fit_assessment: mergeFields(
    cc("basis, met, unmet, missing, contradictory"),
    som(
      "id, account_id, icp, definition_id, definition_version, status, confidence, inputs_hash, assessed_by, assessed_at",
    ),
  ),
  icp_fit_ai_suggestion: mergeFields(
    cc("rationale, suggested_status, evidence_ids"),
    som("id, assessment_id, confidence_band, model, prompt_version, review_status, created_at"),
  ),
  exclusion_override: mergeFields(
    cc("rationale"),
    som("id, account_id, action, decided_by, decided_at"),
  ),
  suppression_record: som(
    "id, scope, contact_id, account_id, email_hash, action, reason, recorded_by, recorded_at",
  ),
  review_item: mergeFields(
    bc("proposed_values"),
    som(
      "id, kind, subject_a, subject_b, reason_codes, score, pair_key, attribute_fingerprint, state, proposed_at, decided_by, decided_at, decision_reason",
    ),
  ),
  import_run: som(
    "id, kind, file_sha256, row_count, state, counts, submitted_by, submitted_at, finished_at, job_id",
  ),
  import_row: som("import_run_id, row_number, outcome, reason_codes, entity_id, matched_id"),
  config_list: som("list, value, label, active, status_label"),

  // Feature 003 (signals and evidence). Free text from sources is confidential commercial data.
  taxonomy_version: som("version, status, released_at, approved_by, note, status_label"),
  signal_type: som(
    "taxonomy_version, key, category, label, kind, default_freshness_days, default_reliability, context_only, status, status_label",
  ),
  signal_source: mergeFields(
    cc("name"),
    som(
      "id, kind, default_reliability, storage_rule, excerpt_max_chars, availability, unavailable_since, created_by, created_at, status_label",
    ),
  ),
  signal: mergeFields(
    cc(
      "source_ref, source_ref_normalised, item_key, observation, excerpt, approval_citation, regulatory_item",
    ),
    som(
      "id, account_id, contact_id, type_key, taxonomy_version, source_id, excerpt_withheld_reason, observed_at, collected_at, published_at, undated, reliability, reliability_overridden_by, extraction_method, extraction_confidence, ai_model, ai_prompt_version, evidence_status, review_status, new_provenance_flag, freshness_days, fresh_until, freshness_state, funding_class, regulatory_status, context_only, reverify_required, retention_policy, retain_until, purged_at, sensitivity, content_fingerprint, created_by, created_by_type, created_at, updated_at",
    ),
  ),
  signal_provenance: som(
    "id, signal_id, seq, kind, actor_id, actor_type, method, source_id, source_ref, detail, occurred_at",
  ),
  signal_tag: som("signal_id, dimension, value"),
  signal_link: som("id, signal_id, entity_type, entity_id, role, linked_by, linked_at"),
  evidence_artifact: mergeFields(
    cc("storage_ref"),
    som("id, signal_id, kind, sha256, size_bytes, classification, retain_until, created_at"),
  ),
  signal_review: mergeFields(
    cc("reason"),
    som("id, signal_id, decision, contradicts_signal_id, reliability_set, decided_by, decided_at"),
  ),
  signal_contradiction: som(
    "id, signal_a, signal_b, created_by, created_at, resolved_at, resolved_by",
  ),

  // Feature 004 (account research and hypotheses). Finding statements and quotes are source-derived
  // text, so confidential commercial; nothing here stores a prompt, a response or a reasoning trace.
  prompt_version: som(
    "id, name, version, template_hash, output_schema_id, output_schema_version, status, approved_by, approved_at",
  ),
  ai_invocation: som(
    "id, occurred_at, provider, model, task, prompt_version_id, schema_version, context_type, context_id, account_id, attempt, input_tokens, output_tokens, cost_micros, latency_ms, validation_result, outcome, refusal_rule_ids, correlation_id, actor_id, actor_type",
  ),
  research_source_rule: mergeFields(
    cc("pattern"),
    som("id, kind, match_type, status, signal_source_kind, created_by, created_at, status_label"),
  ),
  research_run: mergeFields(
    cc("requested_sources, summary_json, attention_note"),
    som(
      "id, account_id, started_by, trigger, state, max_sources, max_cost_micros, reserved_micros, cost_micros, input_tokens, output_tokens, sources_read, dropped_uncited, dropped_unsupported, dropped_protected, dropped_taxonomy, injection_flags, retries, icp_excluded, stop_reason, summary_prompt_version_id, attention_ack_by, attention_ack_at, correlation_id, created_at, started_at, finished_at",
    ),
  ),
  research_source_fetch: mergeFields(
    cc("address, address_normalised, final_address, permitted_excerpt"),
    som(
      "id, run_id, rule_id, outcome, http_status, content_sha256, size_bytes, truncated, injection_rule_ids, flagged, fetched_at",
    ),
  ),
  research_finding: mergeFields(
    cc("statement, supporting_text"),
    som(
      "id, run_id, fetch_id, kind, topic, supporting_text_sha256, basis_finding_ids, second_fetch_id, type_key, extraction_confidence, verified, signal_id, signal_refusal_codes, carried_over_from_run, created_at",
    ),
  ),
  research_schedule: som(
    "account_id, cadence, next_run_at, enabled, created_by, created_at, updated_at",
  ),
  hypothesis_category: som("key, label, active, status_label"),
  service_capability_provisional: som("key, label, active, status_label"),
  account_hypothesis: mergeFields(
    cc("statement, proposed_statement, confidence_explanation"),
    som(
      "id, account_id, origin, acceptance, category, status, not_for_prioritisation, confidence_band, proposed_by_run_id, ai_model, ai_prompt_version_id, created_by, created_at, accepted_by, accepted_at, last_revived_at, last_reviewed_at, flagged_for_review, flag_reason, updated_at",
    ),
  ),
  hypothesis_tag: som("hypothesis_id, dimension, value"),
  hypothesis_evidence: som(
    "id, hypothesis_id, signal_id, role, linked_by, linked_by_type, linked_at",
  ),
  hypothesis_assumption: mergeFields(
    cc("text"),
    som("id, hypothesis_id, source, interpretation_id, added_by, added_at"),
  ),
  hypothesis_status_decision: mergeFields(
    cc("note"),
    som(
      "id, hypothesis_id, from_status, to_status, decided_by, decided_by_type, reason_code, decided_at",
    ),
  ),
  confidence_assessment: mergeFields(
    cc("explanation"),
    som(
      "id, subject_type, subject_id, dimension, band, assessed_by_type, assessed_by, assessed_at",
    ),
  ),
  problem_interpretation: mergeFields(
    cc("matches_json, questions_json, unknowns_json"),
    som(
      "id, account_id, source_signal_id, statement_sha256, ai_model, ai_prompt_version_id, requested_by, cost_micros, created_at",
    ),
  ),
  // Feature 005 (capabilities, offers, claims). Delivery example text is internal-only.
  restricted_phrase_list: mergeFields(
    cc("rules_json, note"),
    som("version, owner, reviewed_by, reviewed_at, created_by, created_at"),
  ),
  claim: mergeFields(
    cc("text"),
    som("id, declared_class, effective_class, status, drafted_by, drafted_at, version_no"),
  ),
  claim_evidence: mergeFields(
    cc("reference"),
    som("id, claim_id, kind, owner, added_by, added_at, expires_at, withdrawn_at, withdrawn_by"),
  ),
  claim_review: mergeFields(cc("note"), som("id, claim_id, decision, reviewer_id, decided_at")),
  lint_disposition: mergeFields(
    cc("reason"),
    som("id, sentence_hash, rule_id, reviewer_id, decided_at"),
  ),
  engagement_offer: som(
    "id, number, key, latest_version_no, in_force_version_no, lock_no, created_at",
  ),
  offer_version: mergeFields(
    cc("snapshot_json, reason"),
    som("offer_id, version_no, snapshot_hash, created_by, created_at"),
  ),
  offer_version_status: mergeFields(
    cc("note"),
    som("id, offer_id, version_no, status, changed_by, changed_at"),
  ),
  offer_limitation: mergeFields(cc("wording"), som("id, offer_id, key, active")),
  offer_limitation_ack: som("id, limitation_id, wording_hash, acknowledged_by, acknowledged_at"),
  offer_capacity: mergeFields(
    cc("reason"),
    som("id, offer_id, period_kind, limit_sessions, effective_from, set_by, set_at"),
  ),
  offer_session_booking: som(
    "id, offer_id, external_ref, state, session_date, period_start, source, recorded_by, recorded_at, updated_at",
  ),
  offer_score_criterion: som("key, label, position"),
  offer_score: mergeFields(
    cc("rationale"),
    som("id, offer_id, criterion_key, score, status, set_by, set_at"),
  ),
  paid_engagement_type: mergeFields(
    cc("scope_json"),
    som("key, name, weeks_min, weeks_max, scope_confirmed, status, lock_no"),
  ),
  paid_engagement_deliverable: mergeFields(
    cc("text"),
    som("id, type_key, in_source, approval, approved_by, decided_at"),
  ),
  service_capability: mergeFields(
    cc(
      "name, description, input_types_json, output_types_json, buyer_problems_json, limitations_json, required_expertise",
    ),
    som("id, slot, potential_paid_type_key, public_claim_status, public_claim_id, lock_no"),
  ),
  capability_evidence: mergeFields(
    cc("reference, note"),
    som("id, capability_id, basis_kind, added_by, added_at"),
  ),
  capability_delivery_example: mergeFields(
    fields("internal_case_study_restricted", "text"),
    som("id, capability_id, added_by, added_at"),
  ),
  capability_offer_link: som("capability_id, offer_id"),

  // Feature 006 (offer routing and lead magnet). Requester email, name and role are business contact data.
  routing_rule_set: mergeFields(
    cc("rules_json, reason"),
    som("version, state, author, created_at, activated_by, activated_at, tests_passed_at"),
  ),
  offer_recommendation: mergeFields(
    cc("explanation, limitations_json, review_reason"),
    som(
      "id, account_id, contact_id, trigger, request_id, rule_set_version, outcome, offer_id, outreach, blocked_reasons_json, eligible_json, excluded_json, matched_json, alternatives_json, ranking_json, ai_invocation_id, ai_fallback, inputs_hash, review_state, reviewed_by, reviewed_at, created_by, created_at",
    ),
  ),
  offer_waitlist_entry: mergeFields(
    cc("reason, closed_reason"),
    som("id, offer_id, account_id, contact_id, added_by, added_at, state, closed_by, closed_at"),
  ),
  notice_version: mergeFields(
    cc("notice_text, consent_text"),
    som("id, version, created_by, created_at, approved_by, approved_at"),
  ),
  consent_record: som(
    "id, request_id, contact_id, email_hash, notice_version_id, consent_given, recorded_at",
  ),
  offer_request: mergeFields(
    bc("email, display_name, role_title, org_name"),
    cc("details_json"),
    som(
      "id, offer_id, form_slug, kind, state, email_hash, org_type, account_id, contact_id, flags_json, submitted_at, reviewed_by, reviewed_at, closed_reason",
    ),
  ),
  lead_magnet_download: som(
    "id, request_id, offer_id, account_id, contact_id, delivered, delivery_failure, link_expires_at, created_at",
  ),
  intake_submission: mergeFields(
    cc("payload_json"),
    som(
      "id, request_id, offer_id, kind, schema_version, account_id, contact_id, classification, submitted_at, review_state",
    ),
  ),

  // Feature 007 (workshop operations). Participant and supplier names are business contact data; notes,
  // findings, briefs, output text and artifact titles and references are confidential.
  workshop: som(
    "id, request_id, offer_id, intake_id, account_id, contact_id, state, duration_minutes, scheduled_at, session_date, booking_id, booking_route, calendar_ref, lock_no, created_by, created_at, updated_at, closed_at",
  ),
  workshop_state_history: mergeFields(
    cc("note"),
    som(
      "id, workshop_id, from_state, to_state, scheduled_from, scheduled_to, changed_by, changed_at",
    ),
  ),
  workshop_participant: mergeFields(
    bc("display_name, role_title"),
    som("id, workshop_id, side, contact_id, user_id, added_by, added_at, removed_at, removed_by"),
  ),
  delivery_effort: som(
    "id, workshop_id, prep_hours, session_hours, people, recorded_by, recorded_at",
  ),
  workshop_artifact: mergeFields(
    cc("title, reference"),
    bc("supplied_by_label"),
    som(
      "id, workshop_id, kind, storage_key, size_bytes, content_sha256, recorded_by, recorded_at, classification, state, quarantine_item_id, hold_rule_ids_json, decided_by, decided_at, file_deleted_at",
    ),
  ),
  workshop_brief: mergeFields(
    cc("content_json, rationale"),
    som(
      "id, workshop_id, version_no, source, ai_invocation_id, model, prompt_version, schema_version, confidence, review_status, reviewed_by, reviewed_at, created_by, created_at",
    ),
  ),
  workshop_finding: mergeFields(
    cc("content_json, waiver_reason, correction_reason"),
    som(
      "id, workshop_id, version_no, kind, schema_version, state, lock_no, created_by, created_at, updated_at, finalised_by, finalised_at, classification",
    ),
  ),
  workshop_output_document: mergeFields(
    cc("sections_json"),
    som(
      "id, workshop_id, finding_id, revision_no, state, edited_by, edited_at, approved_by, approved_at, pdf_storage_key, pdf_sha256, pdf_pages, file_deleted_at",
    ),
  ),
  workshop_output_share: mergeFields(cc("note"), som("id, output_id, how, shared_by, shared_at")),
  // Feature 008 (qualification and paid scope). Names and statements are business contact data; notes,
  // reasons and scope text are confidential commercial; nothing is PHI and nothing holds an amount.
  qualification: som("id, workshop_id, account_id, contact_id, offer_id, created_by, created_at"),
  problem_statement: mergeFields(
    cc("statement"),
    som("id, qualification_id, revision_no, hypothesis_id, finding_id, recorded_by, recorded_at"),
  ),
  qualification_evidence: mergeFields(
    cc("note"),
    bc("stated_by_label"),
    som(
      "id, qualification_id, kind, evidence_ref_id, source, buyer_side, occurred_on, recorded_by, recorded_at",
    ),
  ),
  qualification_evidence_flag: mergeFields(
    cc("reason"),
    som("id, evidence_id, flagged_by, flagged_at"),
  ),
  qualification_fact: som(
    "id, qualification_id, dimension, status, current_version_no, lock_no, updated_at",
  ),
  qualification_fact_version: mergeFields(
    bc("value_json"),
    cc("basis, change_reason"),
    som(
      "id, fact_id, version_no, status, source, occurred_on, via_assessment_id, recorded_by, recorded_at",
    ),
  ),
  qualification_fact_evidence: som("fact_version_id, evidence_id"),
  sql_rule: mergeFields(
    cc("content_json, rationale"),
    som("id, version_no, status, proposed_by, proposed_at, approved_by, approved_at"),
  ),
  qualification_evaluation: mergeFields(
    cc("conditions_json"),
    som(
      "id, qualification_id, rule_id, rule_version_no, offer_key, sql_met, facts_read_json, trigger, evaluated_by, evaluated_at",
    ),
  ),
  qualification_assessment: mergeFields(
    cc("content_json, rationale"),
    som(
      "id, qualification_id, evaluation_id, verdict, rule_conflict, injection_flagged, ai_invocation_id, model, prompt_version, schema_version, confidence, review_status, accepted_dimensions_json, reviewed_by, reviewed_at, created_by, created_at",
    ),
  ),
  qualification_outcome: mergeFields(
    cc("notes, change_reason"),
    som(
      "id, qualification_id, outcome, reason_key, revisit_on, evaluation_id, sql_met, recorded_by, recorded_at",
    ),
  ),
  scoping_call: mergeFields(
    cc("note"),
    bc("attendees"),
    som("id, qualification_id, called_on, recorded_by, recorded_at"),
  ),
  scope_request: mergeFields(
    cc("withdraw_reason"),
    som(
      "id, qualification_id, workshop_id, account_id, offer_id, engagement_type_key, state, current_revision_no, lock_no, created_by, created_at, withdrawn_by, withdrawn_at",
    ),
  ),
  scope_request_revision: mergeFields(
    cc("formats_json, sources_json, senders_json, use_case, environment, change_reason"),
    som("id, scope_request_id, revision_no, evaluation_id, edited_by, edited_at"),
  ),
  // Feature 009 (content and communication). Statements, subjects, bodies and reasons are confidential
  // commercial data; the from-name, reply-to and postal address are business contact data; nothing is PHI,
  // no address of a recipient is stored here, and no token or secret is stored.
  content_opportunity: mergeFields(
    cc("substantive_point"),
    som(
      "id, icp_key, persona_key, offer_id, theme_key, status, lock_no, created_by, created_at, updated_at",
    ),
  ),
  content_opportunity_source: som("id, opportunity_id, kind, ref_id, role, added_by, added_at"),
  content_opportunity_history: mergeFields(
    cc("reason"),
    som("id, opportunity_id, from_status, to_status, changed_by, changed_at"),
  ),
  content_asset: mergeFields(
    cc("title"),
    som("id, opportunity_id, current_version_no, lock_no, created_by, created_at, updated_at"),
  ),
  content_asset_version: mergeFields(
    cc("core_json, persona_json, account_json, change_reason"),
    som(
      "id, asset_id, version_no, text_hash, source, ai_invocation_id, model, prompt_version, schema_version, created_by, created_at",
    ),
  ),
  content_claim_link: som("version_id, statement_ref, claim_id, claim_version_no"),
  content_review: mergeFields(
    cc("findings_json, reason"),
    som("id, version_id, decision, phrase_list_version, reviewer_id, author_id, reviewed_at"),
  ),
  campaign: mergeFields(
    cc("name"),
    som(
      "id, icp_key, offer_id, asset_id, content_version_no, hypothesis_id, kind, approval_reasons_json, state, lock_no, created_by, created_at, updated_at",
    ),
  ),
  campaign_history: mergeFields(
    cc("reason"),
    som("id, campaign_id, from_state, to_state, changed_by, changed_at"),
  ),
  campaign_recipient: mergeFields(
    cc("rationale_json, eligibility_snapshot_json"),
    som(
      "id, campaign_id, account_id, contact_id, state, rationale_rule_version, eligibility_rule_version, exclusion_codes_json, uses_uncertain_hypothesis, removed_at, created_by, created_at",
    ),
  ),
  eligibility_check: mergeFields(
    cc("checks_json"),
    som("id, campaign_recipient_id, phase, eligible, reasons_json, rule_version, checked_at"),
  ),
  message: mergeFields(
    cc("subject, html, text, personal_json, findings_json"),
    som(
      "id, campaign_recipient_id, message_version, content_asset_id, content_version_no, sender_identity_id, headers_json, text_hash, approval_reasons_json, author_id, state, skip_code, provider, provider_message_id, attempts, retry_after, queued_at, sent_at, created_by, created_at, updated_at, thread_ref",
    ),
  ),
  message_approval: mergeFields(
    cc("reason, claims_json"),
    som(
      "id, campaign_id, decision, approver_id, author_id, reasons_json, rule_version, content_asset_id, content_version_no, decided_at",
    ),
  ),
  message_approval_message: som("approval_id, message_id, text_hash"),
  send_attempt: som(
    "id, message_id, attempt_no, outcome, provider, recipient_domain, provider_message_id, error_code, started_at, finished_at",
  ),
  delivery_event: som(
    "id, message_id, provider, provider_event_id, kind, code, occurred_at, recorded_at",
  ),
  unsubscribe_token: som("id, campaign_recipient_id, token_hash, issued_at, used_at, used_via"),
  email_optout: som("id, contact_id, email_hash, kind, source, message_id, recorded_at"),
  sender_identity: mergeFields(
    bc("from_name, reply_to, postal_address"),
    som("id, version_no, sending_subdomain, created_by, created_at"),
  ),
  sender_identity_check: som(
    "id, identity_id, verified, dkim_verified, provider, checked_by, checked_at",
  ),
  email_compliance_policy: mergeFields(
    cc("rules_json, rationale"),
    som(
      "id, version_no, covered_jurisdictions_json, status, proposed_by, proposed_at, approved_by, approved_at",
    ),
  ),
  // Feature 010: webhooks, engagement events and replies. Reply text, quotes and the sender address are
  // business contact data; raw webhook content is sensitive operational metadata; nothing is PHI (a delivery or
  // reply the guard blocks keeps no content).
  webhook_source: som(
    "id, key, source_type, verification_mode, secret_ref, previous_secret_ref, previous_secret_until, sns_topic_arns_json, window_seconds, max_body_bytes, enabled, created_by, created_at, updated_at",
  ),
  webhook_event: som(
    "id, source_id, delivery_id, received_at, verification, failure_code, processing, duplicate_count, raw_headers_json, raw_body, body_removed_at, processed_at, kind, subscription_url_host",
  ),
  sns_subscription: som(
    "id, source_id, topic_arn, webhook_event_id, status, decided_by, decided_at",
  ),
  engagement_event: som(
    "id, account_id, contact_id, category, kind, strength, reliable, weights_version, source_type, source_ref, occurred_at, recorded_at",
  ),
  engagement_projection_cursor: som("name, last_occurred_at, last_event_id, updated_at"),
  inbound_reply: mergeFields(
    bc("from_address, subject, new_text, full_text"),
    som(
      "id, webhook_event_id, message_id, account_id, contact_id, match_method, from_hash, from_other_address, message_id_header, attachments, auto_submitted, hold, unsubscribe_rule, unsubscribe_rule_id, unsubscribe_rule_version, read_at, linked_by, received_at, body_removed_at",
    ),
  ),
  reply_analysis: mergeFields(
    bc("rationale"),
    som(
      "id, reply_id, source, category, confidence, injection_suspected, ai_invocation_id, model, prompt_version, dropped_extracts, set_by, created_at",
    ),
  ),
  reply_extract: mergeFields(
    bc("text, quote, confirmed_text, reason"),
    som("id, analysis_id, reply_id, kind, status, signal_id, decided_by, decided_at"),
  ),
  optout_review: som("id, reply_id, status, decided_by, decided_at"),
  reply_draft: som(
    "id, reply_id, current_version_no, state, retry_after, lock_no, created_by, created_at, updated_at",
  ),
  reply_draft_version: mergeFields(
    bc("statements_json, findings_json"),
    som(
      "id, draft_id, version_no, text_hash, source, ai_invocation_id, model, created_by, created_at",
    ),
  ),
  reply_approval: som("id, draft_id, version_no, text_hash, approver_id, approved_at"),
  reply_send: som(
    "id, draft_id, version_no, attempt_no, outcome, provider, provider_message_id, thread_ref, error_code, started_at, finished_at",
  ),
  // Feature 011: identifiers, codes, references and short rationales only (none PHI, none business contact).
  intent_assessment: som(
    "id, account_id, version_no, dimensions_json, confidence, buying_stage, score, rationale, rules_version, inputs_hash, trigger, created_at",
  ),
  next_best_action: som(
    "id, account_id, assessment_id, action, target_kind, target_id, reason, why_json, evidence_refs_json, contradicting_refs_json, urgency, confidence, owner_role, approval, review_at, alternatives_json, allowed_json, assisted, ai_invocation_id, model, prompt_version, fallback_reason, state, snoozed_until, superseded_by, superseded_reason, no_longer_allowed_rule, inputs_changed_at, rules_version, created_at, updated_at",
  ),
  nba_decision: som(
    "id, action_id, decision, reason_code, notes, owner_user_id, owner_role, due_on, snoozed_until, decided_by, decided_at",
  ),
  intent_cursor: som("name, last_occurred_at, last_event_id, updated_at"),
  intent_pending: som("account_id, first_seen_at, last_seen_at, reasons_json"),
  // Feature 012: identifiers, codes, references and short checked texts. The amount and currency of a
  // buyer-confirmed opportunity value are the only commercial columns.
  opportunity: som(
    "id, account_id, stage, state, offer_key, paid_type_key, owner_user_id, previous_id, flags_json, opened_by, created_at, updated_at, closed_at",
  ),
  opportunity_stage_history: som(
    "id, opportunity_id, from_stage, to_stage, mode, actor_type, actor_id, reason_code, notes, source_event_id, occurred_at, recorded_at",
  ),
  opportunity_value: mergeFields(
    cc("amount_minor, currency"),
    som("id, opportunity_id, evidence_kind, evidence_id, note, recorded_by, recorded_at"),
  ),
  outcome: som(
    "id, opportunity_id, result, reason_code, notes, offer_key, paid_type_key, hypotheses_json, revisit_on, corrects_id, correction_reason, recorded_by, recorded_at",
  ),
  feedback: som(
    "id, opportunity_id, subject_kind, subject_id, source, evidence_status, summary, evidence_refs_json, recorded_by, recorded_at",
  ),
  qualification_event: som(
    "id, opportunity_id, qualification_id, item, old_status, new_status, source_kind, source_id, source_event_id, occurred_at",
  ),
  opportunity_cursor: som("name, last_occurred_at, last_event_id, go_live_at, updated_at"),
  crm_link: som("opportunity_id, crm_ref, updated_at"),
  crm_push: som(
    "id, opportunity_id, change_id, payload_json, state, attempts, last_error, next_attempt_at, created_at, updated_at",
  ),
  experiment: som(
    "id, key, name, hypothesis, design_json, pass_bar_json, started_on, ends_on, state, version_no, created_by, created_at, updated_at",
  ),
  experiment_revision: som(
    "id, experiment_id, version_no, before_json, after_json, reason, revised_by, revised_at",
  ),
  experiment_cohort_member: som(
    "id, experiment_id, account_id, contact_id, added_by, added_at, removed_at, removed_reason",
  ),
  experiment_observation: som(
    "id, experiment_id, kind, account_id, contact_id, channel, text, observed_on, recorded_by, recorded_at",
  ),
  experiment_decision: som(
    "id, experiment_id, decision, rationale, fallback, counts_json, new_ends_on, decided_by, decided_at",
  ),
  analytics_fact: som(
    "id, kind, account_id, offer_key, subject_id, contact_id, occurred_at, source_event_id, details_json, ingested_at",
  ),
  analytics_account: som("account_id, icp_key, fit_status, updated_at"),
  analytics_cursor: som("name, last_occurred_at, last_event_id, updated_at"),
  kpi_target: som(
    "id, kpi_key, version_no, value, status, source, note, reviewed_at, recorded_by, recorded_at",
  ),
  saved_report: som("id, report_key, name, owner_user_id, filters_json, created_at"),
};
