import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Contrast of the design tokens (feature 013, research R-02, WCAG 2.2 1.4.3 and 1.4.11).
const css = readFileSync(resolve(import.meta.dirname, "../src/app/globals.css"), "utf8");

function token(name: string): string {
  const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(css);
  if (!match) throw new Error(`token --${name} is not defined as a #rrggbb value in globals.css`);
  return match[1]!;
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const TEXT_PAIRS: Array<[string, string]> = [
  ["color-text", "color-surface"],
  ["color-text", "color-surface-muted"],
  ["color-text-muted", "color-surface"],
  ["color-text-muted", "color-surface-muted"],
  ["color-accent-text", "color-accent"],
  ["color-danger-text", "color-danger"],
  ["color-link", "color-surface"],
  ["color-ai-text", "color-ai-bg"],
  ["color-confirmed-text", "color-confirmed-bg"],
  ["color-observed-text", "color-observed-bg"],
  ["color-unconfirmed-text", "color-unconfirmed-bg"],
  ["color-danger", "color-surface"],
];

const EDGE_PAIRS: Array<[string, string]> = [
  ["color-focus-ring", "color-surface"],
  ["color-focus-ring", "color-surface-muted"],
  ["color-border-strong", "color-surface"],
  ["color-ai-edge", "color-surface"],
  ["color-confirmed-edge", "color-surface"],
  ["color-observed-edge", "color-surface"],
  ["color-unconfirmed-edge", "color-surface"],
];

describe("design tokens", () => {
  it.each(TEXT_PAIRS)("text %s on %s is at least 4.5:1", (fg, bg) => {
    expect(ratio(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(EDGE_PAIRS)("component edge %s against %s is at least 3:1", (fg, bg) => {
    expect(ratio(token(fg), token(bg))).toBeGreaterThanOrEqual(3);
  });

  it("defines a focus ring and the target-size tokens", () => {
    expect(css).toMatch(/--focus-ring-width:\s*3px/);
    expect(css).toMatch(/--target-min:\s*24px/);
    expect(css).toMatch(/--target-primary-tablet:\s*44px/);
  });

  it("defines a pattern class per evidence label so colour is never the only cue", () => {
    for (const cls of [
      "evidence-ai",
      "evidence-confirmed",
      "evidence-observed",
      "evidence-unconfirmed",
    ]) {
      expect(css).toContain(`.${cls}`);
    }
  });

  it("has no dark mode", () => {
    expect(css).not.toMatch(/prefers-color-scheme:\s*dark/);
  });
});
