import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "../../lib/cn.js";

const alertVariants = cva("rounded-md border p-3 text-sm", {
  variants: {
    tone: {
      info: "border-border-strong bg-surface-muted text-text",
      danger: "border-danger bg-surface text-danger",
    },
  },
  defaultVariants: { tone: "info" },
});

export interface AlertProps
  extends HTMLAttributes<HTMLDivElement>, VariantProps<typeof alertVariants> {}

/** Danger alerts use role="alert" (assertive); info alerts use role="status" (polite). */
export function Alert({ className, tone, ...props }: AlertProps) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn(alertVariants({ tone }), className)}
      {...props}
    />
  );
}
