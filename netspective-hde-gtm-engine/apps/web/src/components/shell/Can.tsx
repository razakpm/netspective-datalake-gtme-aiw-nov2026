import type { ReactNode } from "react";

/** Renders its children only when the right is held. The control is absent, not disabled (FR-010). */
export function Can({
  permission,
  permissions,
  children,
}: {
  permission: string;
  permissions: readonly string[];
  children: ReactNode;
}) {
  return permissions.includes(permission) ? <>{children}</> : null;
}
