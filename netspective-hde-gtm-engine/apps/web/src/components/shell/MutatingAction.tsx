import { Slot } from "@radix-ui/react-slot";
import type { ReactNode } from "react";

/**
 * Wraps every control that causes a non-GET call (ui-contracts section 5). It renders only with its right and
 * marks the control `data-mutates="true"`, which the read-only tests count.
 */
export function MutatingAction({
  permission,
  permissions,
  children,
}: {
  permission: string;
  permissions: readonly string[];
  children: ReactNode;
}) {
  if (!permissions.includes(permission)) return null;
  return <Slot data-mutates="true">{children}</Slot>;
}
