/** Text from the API is rendered as text, never as HTML (FR-021). React escapes children; this makes it explicit. */
export function SafeText({ text, className }: { text: string; className?: string }) {
  return <span className={className}>{text}</span>;
}
