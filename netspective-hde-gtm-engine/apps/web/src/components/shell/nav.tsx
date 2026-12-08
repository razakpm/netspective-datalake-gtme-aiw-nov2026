"use client";
import { usePathname } from "next/navigation.js";
import { groupedNav, type WorkspaceRoute } from "../../lib/workspaces.js";

// Manifest-driven navigation (feature 013, FR-001): grouped by workspace, an item only when the person holds its
// read right. Hiding links is a convenience only: the API enforces every permission on every request.

export interface NavItem {
  label: string;
  href: string;
  permission: string;
}

const hrefOf = (route: WorkspaceRoute): string => route.href ?? route.path;

/** The visible links as a flat list in manifest order (used by tests and by anything that needs no grouping). */
export function visibleNavItems(permissions: readonly string[]): NavItem[] {
  return groupedNav(permissions).flatMap((g) =>
    g.routes.map((route) => ({ label: route.label, href: hrefOf(route), permission: route.read })),
  );
}

/** A link is current when the path is its route or sits below it (`/pipeline/o1` is under `/pipeline`). */
function isCurrent(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Nav({ permissions }: { permissions: readonly string[] }) {
  const pathname = usePathname();
  const groups = groupedNav(permissions);
  if (groups.length === 0) return null;
  // The most specific matching link is the current one; siblings that merely share a prefix are not.
  const all = groups.flatMap((g) => g.routes.map(hrefOf));
  const current = all.filter((h) => isCurrent(pathname, h)).sort((a, b) => b.length - a.length)[0];
  return (
    <nav aria-label="Main" className="border-b border-border bg-surface-muted px-4 py-2">
      <ul className="flex flex-wrap gap-x-6 gap-y-2">
        {groups.map((g) => (
          <li key={g.key}>
            <span
              className="block text-xs font-semibold uppercase text-text-muted"
              id={`nav-${g.key}`}
            >
              {g.label}
            </span>
            <ul aria-labelledby={`nav-${g.key}`} className="flex flex-wrap gap-x-3">
              {g.routes.map((route) => (
                <li key={`${route.path}|${route.label}`}>
                  <a
                    className="text-link underline"
                    href={hrefOf(route)}
                    {...(hrefOf(route) === current ? { "aria-current": "page" as const } : {})}
                  >
                    {route.label}
                  </a>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </nav>
  );
}
