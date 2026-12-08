import { visibleRoutes } from "../../lib/workspaces.js";

// One link to each workspace an account touches (feature 013, FR-012, SC-009), shown only when the person may
// open its target, so every other workspace is one selection away from an account.
export function RelatedLinks({
  accountId,
  permissions,
}: {
  accountId: string;
  permissions: readonly string[];
}) {
  const open = new Set(visibleRoutes(permissions).map((r) => r.path));
  const links = [
    {
      label: "Stakeholders",
      href: `/accounts/${encodeURIComponent(accountId)}/stakeholders`,
      route: "/accounts/[id]/stakeholders",
    },
    { label: "Workshops", href: "/workshops", route: "/workshops" },
    { label: "Qualification", href: "/qualifications", route: "/qualifications" },
    { label: "Opportunity", href: "/pipeline", route: "/pipeline" },
    { label: "Campaigns", href: "/campaigns", route: "/campaigns" },
  ].filter((l) => open.has(l.route));
  if (links.length === 0) return null;
  return (
    <nav aria-label="Related to this account">
      <h2 className="text-base font-semibold">Related</h2>
      <ul className="flex flex-wrap gap-3">
        {links.map((l) => (
          <li key={l.label}>
            <a className="text-link underline" href={l.href}>
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
