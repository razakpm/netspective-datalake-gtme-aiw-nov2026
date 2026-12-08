/** Shown instead of text the PHI boundary held. It says "held" and never shows the content (FR-021). */
export function HeldNotice() {
  return (
    <span className="rounded border border-border-strong bg-surface-muted px-2 py-0.5 text-xs text-text">
      Content held for review
    </span>
  );
}
