/** First focusable element on every page; visible when focused (WCAG 2.4.1). */
export function SkipLink() {
  return (
    <a
      href="#main"
      className="absolute left-2 top-2 -translate-y-20 rounded bg-surface px-3 py-2 text-text focus:translate-y-0"
    >
      Skip to main content
    </a>
  );
}
