import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "../../lib/cn.js";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold",
  {
    variants: {
      tone: {
        neutral: "border border-border-strong bg-surface-muted text-text",
        "evidence-ai": "evidence-ai",
        "evidence-confirmed": "evidence-confirmed",
        "evidence-observed": "evidence-observed",
        "evidence-unconfirmed": "evidence-unconfirmed",
        danger: "bg-danger text-danger-text",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
