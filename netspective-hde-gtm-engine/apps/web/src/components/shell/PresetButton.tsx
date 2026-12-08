"use client";
import { Button } from "../ui/button.js";

/** Applies the filter the home dashboard tile counts, so the screen and its tile show the same list. */
export function PresetButton({ onApply }: { onApply: () => void }) {
  return (
    <Button onClick={onApply} aria-label="Match the dashboard count">
      Match the dashboard
    </Button>
  );
}
