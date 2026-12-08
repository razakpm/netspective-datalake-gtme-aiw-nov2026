import type { HTMLAttributes } from "react";
import { cn } from "../../lib/cn.js";

/** A loading placeholder; announced as busy text, not as content. */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      className={cn("animate-pulse rounded bg-surface-muted", className)}
      {...props}
    />
  );
}
