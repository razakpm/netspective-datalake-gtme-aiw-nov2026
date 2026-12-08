import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "../../lib/cn.js";

export const buttonVariants = cva(
  "inline-flex min-h-6 min-w-6 items-center justify-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-60",
  {
    variants: {
      variant: {
        primary: "primary-action bg-accent text-accent-text hover:opacity-90",
        secondary: "border border-border-strong bg-surface text-text hover:bg-surface-muted",
        danger: "bg-danger text-danger-text hover:opacity-90",
        link: "text-link underline",
      },
    },
    defaultVariants: { variant: "secondary" },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({ className, variant, asChild, type = "button", ...props }: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      className={cn(buttonVariants({ variant }), className)}
      {...(asChild ? {} : { type })}
      {...props}
    />
  );
}
