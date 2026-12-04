// Only the new text of a reply counts (feature 010, research R-07). Pure. It drops quoted lines, everything
// after a reply separator or an Outlook header block, and a signature after "-- ".

const SEPARATORS: RegExp[] = [
  /^On .{1,200}wrote:\s*$/im,
  /^-{2,}\s*Original Message\s*-{2,}\s*$/im,
  /^_{8,}\s*$/m,
  /^From:\s.+\n(?:.*\n){0,3}?(Sent|Date):\s.+$/im,
  /^-- ?$/m,
];

export function newText(body: string): string {
  let text = body.replace(/\r\n/g, "\n");
  for (const sep of SEPARATORS) {
    const m = sep.exec(text);
    if (m) text = text.slice(0, m.index);
  }
  return text
    .split("\n")
    .filter((line) => !/^\s*>/.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
