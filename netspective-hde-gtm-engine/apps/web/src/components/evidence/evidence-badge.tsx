import { BadgeCheck, CircleHelp, Eye, Sparkles } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "../../lib/cn.js";
import {
  evidenceLabel,
  type EvidenceDisplay,
  type EvidenceLabel,
} from "../../lib/evidence-status.js";

// The one evidence badge used on every screen (feature 013, FR-007). The status is carried by words and an icon
// as well as colour and pattern. When a drill-down exists it is a button, so the keyboard reaches it.

const STYLE: Record<EvidenceLabel, { cls: string; Icon: typeof Eye }> = {
  "AI hypothesis": { cls: "evidence-ai", Icon: Sparkles },
  "Buyer-confirmed": { cls: "evidence-confirmed", Icon: BadgeCheck },
  Observed: { cls: "evidence-observed", Icon: Eye },
  Unconfirmed: { cls: "evidence-unconfirmed", Icon: CircleHelp },
};

export interface EvidenceBadgeProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** A stored status in the signals or intent vocabulary. */
  status?: string | null;
  /** A display already mapped from another vocabulary (qualification fact, reply extract). */
  display?: EvidenceDisplay;
  onOpen?: () => void;
}

export const EvidenceBadge = forwardRef<HTMLButtonElement, EvidenceBadgeProps>(
  function EvidenceBadge({ status, display, onOpen, onClick, className, ...rest }, ref) {
    const d = display ?? evidenceLabel(status);
    const { cls, Icon } = STYLE[d.label];
    const name = `Evidence status: ${d.label}${d.qualifier ? `, ${d.qualifier}` : ""}`;
    const content = (
      <>
        <Icon aria-hidden="true" size={14} />
        <span>{d.label}</span>
        {d.qualifier ? <span className="font-normal">: {d.qualifier}</span> : null}
      </>
    );
    const common = cn(
      "inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold",
      cls,
      className,
    );
    // A dialog trigger (Radix asChild) passes its own onClick; either way the badge opens something, so it is a button.
    if (onOpen || onClick) {
      return (
        <button
          ref={ref}
          type="button"
          data-evidence-badge
          aria-label={name}
          title={name}
          className={common}
          {...rest}
          onClick={onClick ?? onOpen}
        >
          {content}
        </button>
      );
    }
    return (
      <span data-evidence-badge aria-label={name} title={name} className={common}>
        {content}
      </span>
    );
  },
);
