// Foundation roles and permissions (spec FR-004, FR-008). The role matrix is a hypothesis pending the
// GTM lead (open question #27); later features add their own permissions.

export const PERMISSIONS = [
  "users.manage",
  "audit.read",
  "jobs.read",
  "webhooks.read",
  "quarantine.review",
  "ai_invocations.read",
  "providers.manage",
  // Feature 002 (accounts, contacts, ICP). Role mapping is a hypothesis (open question #32).
  "accounts.read",
  "accounts.import",
  "accounts.edit",
  "contacts.read",
  "contacts.import",
  "contacts.edit",
  "contacts.erase",
  "stakeholders.edit",
  "evidence.record",
  "review.decide",
  "icp.read",
  "icp.assess",
  "icp.manage",
  "icp.override",
  "suppressions.lift",
  // Feature 003 (signals and evidence). Role mapping is a hypothesis (open question #38).
  "signals.read",
  "signals.record",
  "signals.review",
  "signals.sources.manage",
  // Feature 004 (account research and hypotheses). Role mapping is a hypothesis (open question #46).
  "research.read",
  "research.run",
  "research.sources.manage",
  "hypotheses.read",
  "hypotheses.edit",
  "hypotheses.review",
  // Feature 005 (capabilities, offers, claims). Role mapping is a hypothesis (open question #48).
  "capabilities.read",
  "capabilities.edit",
  "capabilities.examples.read",
  "offers.read",
  "offers.edit",
  "offers.status.change",
  "offers.limitations.acknowledge",
  "offers.capacity.edit",
  "offers.bookings.edit",
  "claims.read",
  "claims.draft",
  "claims.approve",
  "claims.phrases.manage",
  "paid_types.edit",
  "paid_types.approve",
  // Feature 006 (offer routing and lead magnet). Role mapping is a hypothesis (open question #51).
  "offers.recommend",
  "requests.read",
  "requests.review",
  "waitlist.edit",
  "routing.rules.manage",
  "notices.manage",
  "notices.approve",
  // Feature 007 (workshop operations). Role mapping is a hypothesis (open question #53).
  "workshops.read",
  "workshops.edit",
  "workshops.output.approve",
  // Feature 008 (qualification and paid scope). Role mapping is a hypothesis (open question #56).
  "qualification.read",
  "qualification.edit",
  "qualification.confirm",
  "scope.requests.edit",
  "qualification.rules.manage",
  "qualification.rules.approve",
  // Feature 009 (content and communication). Role mapping is a hypothesis (open question #58).
  "content.read",
  "content.edit",
  "content.approve",
  "campaigns.read",
  "campaigns.edit",
  "campaigns.approve",
  "campaigns.send",
  "email.settings.manage",
  "email.settings.approve",
  // Feature 010 (engagement and replies). Role mapping is a hypothesis (open question #59).
  "engagement.read",
  "replies.read",
  "replies.triage",
  "replies.approve",
  "buyer_statements.confirm",
  "webhooks.manage",
  // Feature 011 (intent and next best action). Role mapping is a hypothesis (open question #60).
  "intent.read",
  "intent.decide",
  "intent.approve",
  // Feature 012 (pipeline, experiments, analytics). Role mapping is a hypothesis (open question #61).
  "opportunities.read",
  "opportunities.edit",
  "opportunities.value.read",
  "opportunities.value.record",
  "experiments.read",
  "experiments.manage",
  "experiments.decide",
  "analytics.read",
  "analytics.targets.manage",
  "crm.manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_KEYS = [
  "gtm_operator",
  "research_analyst",
  "technical_sme_reviewer",
  "sales_service_lead",
  "campaign_approver",
  "administrator",
  "read_only_executive",
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

const READERS = [
  "accounts.read",
  "contacts.read",
  "icp.read",
  "signals.read",
  "research.read",
  "hypotheses.read",
  "capabilities.read",
  "offers.read",
  "claims.read",
  "workshops.read",
  "qualification.read",
  "content.read",
  "campaigns.read",
  "engagement.read",
  "replies.read",
  "intent.read",
  "opportunities.read",
  "experiments.read",
  "analytics.read",
] as const;

// Feature 010: operators, service leads and analysts triage replies and confirm buyer statements.
const REPLY_TRIAGE = ["replies.triage", "buyer_statements.confirm"] as const;

// Feature 005: the service lead also covers delivery-lead duties (no separate role exists yet).
const SERVICE_LEAD_CATALOGUE = [
  "capabilities.edit",
  "capabilities.examples.read",
  "offers.edit",
  "offers.status.change",
  "offers.limitations.acknowledge",
  "offers.capacity.edit",
  "offers.bookings.edit",
  "paid_types.edit",
  "claims.approve",
  "paid_types.approve",
] as const;

// Feature 006: operators work the recommendations, the request inbox and the wait-list.
const OPERATOR_OFFER_ROUTING = [
  "offers.recommend",
  "requests.read",
  "requests.review",
  "waitlist.edit",
] as const;

// Feature 008: the service lead records and confirms qualification, creates scope requests and proposes rules.
const SERVICE_LEAD_QUALIFICATION = [
  "qualification.edit",
  "qualification.confirm",
  "scope.requests.edit",
  "qualification.rules.manage",
] as const;

// Feature 012: operators and the service lead move opportunities and run experiments; only the service
// lead (and administrators) record a buyer-confirmed value, decide an experiment and manage targets.
const PIPELINE_EDIT = ["opportunities.edit", "experiments.manage"] as const;
const PIPELINE_LEAD = [
  "opportunities.value.read",
  "opportunities.value.record",
  "experiments.decide",
  "analytics.targets.manage",
] as const;

export const FOUNDATION_ROLE_PERMISSIONS: Readonly<Record<RoleKey, readonly Permission[]>> = {
  gtm_operator: [
    "jobs.read",
    "webhooks.read",
    ...READERS,
    "accounts.import",
    "accounts.edit",
    "contacts.import",
    "contacts.edit",
    "review.decide",
    "stakeholders.edit",
    "evidence.record",
    "icp.assess",
    "signals.record",
    "research.run",
    "hypotheses.edit",
    "claims.draft",
    ...OPERATOR_OFFER_ROUTING,
    "workshops.edit",
    "content.edit",
    "campaigns.edit",
    "campaigns.send",
    ...REPLY_TRIAGE,
    "intent.decide",
    ...PIPELINE_EDIT,
  ],
  research_analyst: [
    ...READERS,
    "requests.read",
    "icp.assess",
    "signals.record",
    "research.run",
    "hypotheses.edit",
    "claims.draft",
    "content.edit",
    ...REPLY_TRIAGE,
    "intent.decide",
  ],
  technical_sme_reviewer: [...READERS, "signals.review", "hypotheses.review"],
  sales_service_lead: [
    ...READERS,
    "stakeholders.edit",
    "evidence.record",
    ...SERVICE_LEAD_CATALOGUE,
    ...OPERATOR_OFFER_ROUTING,
    "routing.rules.manage",
    "workshops.edit",
    "workshops.output.approve",
    ...SERVICE_LEAD_QUALIFICATION,
    "content.edit",
    "campaigns.edit",
    "campaigns.send",
    "email.settings.manage",
    ...REPLY_TRIAGE,
    "replies.approve",
    "intent.decide",
    "intent.approve",
    ...PIPELINE_EDIT,
    ...PIPELINE_LEAD,
  ],
  campaign_approver: [
    "claims.read",
    "claims.draft",
    "claims.approve",
    "claims.phrases.manage",
    "notices.manage",
    "notices.approve",
    "content.read",
    "campaigns.read",
    "content.approve",
    "campaigns.approve",
    "email.settings.approve",
    "engagement.read",
    "replies.read",
    "replies.approve",
  ],
  administrator: [...PERMISSIONS],
  read_only_executive: [
    "audit.read",
    "jobs.read",
    "ai_invocations.read",
    ...READERS,
    "opportunities.value.read",
  ],
};

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}

/** Permissions that only a human may hold: user management, quarantine review and any approval. */
export function isRestrictedPermission(key: string): boolean {
  return (
    key === "users.manage" ||
    key === "quarantine.review" ||
    key.endsWith(".approve") ||
    key === "icp.manage" ||
    key === "icp.override" ||
    key === "suppressions.lift" ||
    key === "contacts.erase" ||
    key === "signals.review" ||
    key === "hypotheses.review" ||
    key === "routing.rules.manage" ||
    key === "qualification.confirm" ||
    key === "webhooks.manage" ||
    key === "opportunities.value.record" ||
    key === "experiments.decide" ||
    key === "analytics.targets.manage" ||
    key === "crm.manage"
  );
}

/** Roles that carry approval or administrative authority even before they hold permissions. */
export const RESTRICTED_ROLE_KEYS: readonly string[] = [
  "administrator",
  "campaign_approver",
  "technical_sme_reviewer",
];
