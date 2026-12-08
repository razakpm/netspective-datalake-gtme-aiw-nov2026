import type { InputHTMLAttributes } from "react";
import { cn } from "../../lib/cn.js";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "min-h-6 w-full rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm text-text",
        className,
      )}
      {...props}
    />
  );
}
