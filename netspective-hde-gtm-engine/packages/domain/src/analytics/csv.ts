// A small CSV writer for exports (FR-033, research R-11). Pure. RFC 4180 quoting, and a guard against spreadsheet
// formula injection: a cell that starts with `=`, `+`, `-` or `@` gets a leading apostrophe.

export type CsvCell = string | number | boolean | null | undefined;

function cell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  let text = typeof value === "string" ? value : String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A header row, then each row, with CRLF line ends and a trailing newline. */
export function toCsv(columns: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  const lines = [columns.map(cell).join(","), ...rows.map((r) => r.map(cell).join(","))];
  return `${lines.join("\r\n")}\r\n`;
}
