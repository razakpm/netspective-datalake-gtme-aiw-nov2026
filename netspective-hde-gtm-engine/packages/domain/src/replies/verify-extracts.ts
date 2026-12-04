// The extract verifier (feature 010, research R-11; spec FR-024). Pure. An assistant extract is kept only when
// its quote is in the reply's new text (after whitespace and case are normalised) and every person-like name in
// its text (two or more capitalised words in a row) also appears in its quote. The model can suggest; it cannot
// put words in the buyer's mouth.

export interface ExtractLike {
  kind: string;
  text: string;
  quote: string;
}

const norm = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const NAME = /\b[A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)+\b/g;

/** Person-like names in a text: runs of two or more capitalised words. */
export function namesIn(text: string): string[] {
  return [...text.matchAll(NAME)].map((m) => m[0]);
}

export function verifyExtracts<E extends ExtractLike>(
  extracts: readonly E[],
  newText: string,
): { kept: E[]; dropped: number } {
  const body = norm(newText);
  const kept = extracts.filter((e) => {
    const quote = norm(e.quote);
    if (!quote || !body.includes(quote)) return false;
    return namesIn(e.text).every((n) => quote.includes(norm(n)));
  });
  return { kept, dropped: extracts.length - kept.length };
}
