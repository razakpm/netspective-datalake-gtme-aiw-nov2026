// The workspace manifest (feature 013, data-model.md and ui-contracts.md section 1): the single source for
// navigation, dashboard tiles, server page guards and tests. Hiding a link is a convenience; the API enforces
// every right on every request.

export type WorkspaceKey =
  | "target_account"
  | "signal_feed"
  | "offer"
  | "workshop"
  | "stakeholder"
  | "content_campaign"
  | "qualification_opportunity"
  | "analytics"
  | "administration";

export interface WorkspaceRoute {
  /** A Next route pattern, for example `/accounts/[id]/workspace`. */
  path: string;
  label: string;
  /** The permission needed to open the route. */
  read: string;
  /** Permissions that unlock editing controls on the route (for the read-only tests). */
  edit: readonly string[];
  /** Whether the route is shown as a navigation link. */
  inNav: boolean;
  /** Where the link goes when it differs from the pattern (a nav link cannot hold a dynamic segment). */
  href?: string;
}

export interface Workspace {
  key: WorkspaceKey;
  label: string;
  routes: readonly WorkspaceRoute[];
  /** The dashboard tile the workspace owns, if any. */
  tile?: string;
}

const r = (
  path: string,
  label: string,
  read: string,
  edit: readonly string[] = [],
  inNav = true,
): WorkspaceRoute => ({ path, label, read, edit, inNav });

export const WORKSPACES: readonly Workspace[] = [
  {
    key: "target_account",
    label: "Target Account",
    routes: [
      r("/accounts", "Accounts", "accounts.read", ["accounts.edit"]),
      r("/accounts/import", "Import accounts", "accounts.import", ["accounts.import"], false),
      r("/review", "Review queue", "accounts.read", ["review.decide"]),
      r(
        "/accounts/[id]/workspace",
        "Account workspace",
        "accounts.read",
        ["accounts.edit", "hypotheses.edit", "icp.assess", "icp.override", "intent.decide"],
        false,
      ),
    ],
  },
  {
    key: "signal_feed",
    label: "Signal Feed",
    tile: "approvals_signals",
    routes: [r("/signals", "Signals", "signals.read", ["signals.record", "signals.review"])],
  },
  {
    key: "offer",
    label: "Offer",
    tile: "capacity",
    routes: [
      r("/offers", "Offers", "offers.read", ["offers.edit"]),
      r("/capabilities", "Capabilities", "capabilities.read", ["capabilities.edit"]),
      r("/claims", "Claims", "claims.read", ["claims.draft", "claims.approve"]),
    ],
  },
  {
    key: "workshop",
    label: "Workshop",
    tile: "workshops_week",
    routes: [
      r("/workshops", "Workshops", "workshops.read", ["workshops.edit"]),
      r("/workshops/[id]", "Workshop", "workshops.read", ["workshops.edit"], false),
      r("/requests", "Requests", "requests.read", ["requests.review"]),
      r("/requests", "Notices", "notices.manage", ["notices.approve"]),
    ],
  },
  {
    key: "stakeholder",
    label: "Stakeholder",
    routes: [
      r("/stakeholders", "Stakeholders", "contacts.read", [
        "stakeholders.edit",
        "evidence.record",
        "contacts.edit",
        "contacts.erase",
      ]),
      r("/contacts/import", "Import contacts", "contacts.import", ["contacts.import"], false),
      r(
        "/accounts/[id]/stakeholders",
        "Account stakeholders",
        "contacts.read",
        ["stakeholders.edit", "evidence.record", "contacts.edit"],
        false,
      ),
    ],
  },
  {
    key: "content_campaign",
    label: "Content & Campaign",
    tile: "approvals_campaigns",
    routes: [
      r("/content", "Content", "content.read", ["content.edit"]),
      r("/content/[id]", "Content item", "content.read", ["content.edit"], false),
      r("/campaigns", "Campaigns", "campaigns.read", ["campaigns.edit"]),
      r(
        "/campaigns/[id]",
        "Campaign",
        "campaigns.read",
        ["campaigns.edit", "campaigns.approve"],
        false,
      ),
      r(
        "/campaigns/approvals",
        "Campaign approvals",
        "campaigns.read",
        ["campaigns.approve"],
        false,
      ),
      r("/replies", "Replies", "replies.read", ["replies.triage", "replies.approve"]),
      r("/replies/[id]", "Reply", "replies.read", ["replies.triage", "replies.approve"], false),
    ],
  },
  {
    key: "qualification_opportunity",
    label: "Qualification / Opportunity",
    routes: [
      r("/qualifications", "Qualification", "qualification.read", ["qualification.edit"]),
      r(
        "/qualifications/[id]",
        "Qualification record",
        "qualification.read",
        ["qualification.edit", "qualification.confirm"],
        false,
      ),
      r("/pipeline", "Pipeline", "opportunities.read", ["opportunities.edit"]),
      r(
        "/pipeline/[id]",
        "Opportunity",
        "opportunities.read",
        ["opportunities.edit", "opportunities.value.record"],
        false,
      ),
    ],
  },
  {
    key: "analytics",
    label: "Analytics",
    tile: "experiment",
    routes: [
      r("/next-best-actions", "Next best actions", "intent.read", ["intent.decide"]),
      r("/experiments", "Experiments", "experiments.read", ["experiments.manage"]),
      r(
        "/experiments/[id]",
        "Experiment",
        "experiments.read",
        ["experiments.manage", "experiments.decide"],
        false,
      ),
      r("/analytics", "Analytics", "analytics.read", ["analytics.targets.manage"]),
    ],
  },
  {
    key: "administration",
    label: "Administration",
    routes: [
      r("/admin/users", "Users", "users.manage"),
      r("/admin/audit", "Audit", "audit.read"),
      r("/admin/jobs", "Jobs", "jobs.read"),
      r("/admin/webhooks", "Webhooks", "webhooks.read"),
      r("/admin/quarantine", "Quarantine", "quarantine.review"),
      r("/admin/icps", "ICP definitions", "icp.read", ["icp.manage"]),
      r("/ai-invocations", "AI invocations", "ai_invocations.read"),
      r("/providers", "Providers", "providers.manage"),
      r("/settings/email", "Email settings", "email.settings.manage"),
    ],
  },
];

/** Pages that are not workspace screens: the home dashboard (open to anyone with a visible route), public pages and the no-access page. */
export const EXEMPT_PAGES: readonly string[] = [
  "/",
  "/no-access",
  "/public/offers/[slug]",
  "/public/unsubscribe/[token]",
];

export function visibleRoutes(permissions: readonly string[]): WorkspaceRoute[] {
  const held = new Set(permissions);
  return WORKSPACES.flatMap((w) => w.routes).filter((route) => held.has(route.read));
}

export interface NavGroup {
  key: WorkspaceKey;
  label: string;
  routes: WorkspaceRoute[];
}

/** Navigation groups for the person's rights; a group with no visible link is omitted. */
export function groupedNav(permissions: readonly string[]): NavGroup[] {
  const held = new Set(permissions);
  const groups: NavGroup[] = [];
  for (const w of WORKSPACES) {
    const routes = w.routes.filter((route) => route.inNav && held.has(route.read));
    if (routes.length > 0) groups.push({ key: w.key, label: w.label, routes });
  }
  return groups;
}
