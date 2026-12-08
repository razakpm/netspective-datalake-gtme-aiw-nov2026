import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Feature 013 (T062): a screen that changes something marks the control that does it `data-mutates="true"`
// (directly or through `MutatingAction`), so the read-only checks can count them. This is a static scan of
// `src/app`: a button or form that runs a facade call must sit in a file that carries the marker, unless the
// file is one of the public forms or a read-only view listed below.
const ROOT = join(import.meta.dirname, "../src/app");
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".tsx") ? [p] : [];
  });

// Public forms are for visitors, not operators; they send no operator right.
const PUBLIC = /[\\/]public[\\/]/;
// Read-only views whose buttons only filter, sort, open or page.
const READ_ONLY = new Set([
  "accounts-view.tsx",
  "audit-viewer.tsx",
  "nba-queue.tsx",
  "reply-inbox.tsx",
  "workshops-view.tsx",
  "qualifications-view.tsx",
  "experiment-list.tsx",
  "jobs-view.tsx",
  "pipeline-board.tsx",
  "engagement-panel.tsx",
  "recipients-panel.tsx",
  "message-preview.tsx",
  "conditions-panel.tsx",
  "qualification-workspace.tsx",
  "findings-offer1.tsx",
  "findings-offer6.tsx",
  "findings-panel.tsx",
]);

describe("mutating controls are marked", () => {
  const files = walk(ROOT).filter(
    (f) => !PUBLIC.test(f) && /<(button|Button|form)\b/.test(readFileSync(f, "utf8")),
  );

  it("scans the screens", () => expect(files.length).toBeGreaterThan(20));

  it.each(files.map((f) => [f.slice(ROOT.length + 1), f] as const))(
    "%s marks its mutating controls or is read-only",
    (name, f) => {
      const base = name.split(/[\\/]/).pop()!;
      const src = readFileSync(f, "utf8");
      const mutates = /data-mutates|MutatingAction/.test(src);
      if (READ_ONLY.has(base)) {
        // a read-only file must not call a state-changing facade method from a handler
        expect(src).not.toMatch(/\.(post|put|patch|delete)\(/);
        return;
      }
      expect(mutates, `${name} has buttons but no data-mutates marker`).toBe(true);
    },
  );
});
