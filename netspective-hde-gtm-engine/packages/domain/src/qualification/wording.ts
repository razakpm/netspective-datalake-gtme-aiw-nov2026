// What a qualification or scope text may not say (feature 008, spec FR-022, FR-025, FR-029).
// Pure. Unlike feature 007's findings check, the bare word "budget" is allowed here, because the funding
// path is labelled "data or AI budget" and "operating budget". A figure next to it is not.

export type QualificationTextProblem =
  | "price_stated"
  | "staffing_stated"
  | "service_level_stated"
  | "warranty_stated"
  | "guarantee_stated";

const PRICE = [
  /[$€£]\s?\d/,
  /\b\d[\d,.]*\s?(usd|eur|gbp|dollars?|euros?|pounds?)\b/i,
  /\b(price[ds]?|pricing|fees?|discount(s|ed)?|invoices?|quotation|rate card)\b/i,
  /\bquote[sd]?\s+(for|of|at)\b/i,
  /\bbudgets?\b[^.\n]{0,20}\d/i,
  /\d[\d,.]*\s?[kmb]?\s*(of\s+)?(in\s+)?budgets?\b/i,
];
const STAFFING = [
  /\bftes?\b/i,
  /\bheadcount\b/i,
  /\bstaffed\s+(with|by)\b/i,
  /\b\d+\s+(consultants?|engineers?|developers?|analysts?)\b/i,
];
const SERVICE_LEVEL = [/\bslas?\b/i, /\buptime\b/i, /\bservice[ -]levels?\b/i];
const WARRANTY = /\bwarrant(y|ies)\b/i;
const GUARANTEE = /\bguarantee(s|d|ing)?\b/i;

export function qualificationTextProblems(texts: readonly string[]): QualificationTextProblem[] {
  const found = new Set<QualificationTextProblem>();
  for (const value of texts) {
    if (PRICE.some((p) => p.test(value))) found.add("price_stated");
    if (STAFFING.some((p) => p.test(value))) found.add("staffing_stated");
    if (SERVICE_LEVEL.some((p) => p.test(value))) found.add("service_level_stated");
    if (WARRANTY.test(value)) found.add("warranty_stated");
    if (GUARANTEE.test(value)) found.add("guarantee_stated");
  }
  return [...found];
}

const URL_LIKE = /\b(https?:\/\/|www\.)/i;
const HOST_LIKE = /\b[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)*\.[a-z]{2,}\b/i;
const IP_LIKE = /\b\d{1,3}(\.\d{1,3}){3}\b/;
const CREDENTIAL_LIKE = [
  /\b(password|passwd|pwd|secret|token|api[_ -]?key|bearer)\b\s*[:=]/i,
  /[A-Za-z0-9+/_-]{32,}/,
];

/** An environment is described by name or type only: no link, host, address or credential. */
export function environmentProblems(value: string): "environment_not_accepted"[] {
  const bad =
    URL_LIKE.test(value) ||
    HOST_LIKE.test(value) ||
    IP_LIKE.test(value) ||
    CREDENTIAL_LIKE.some((p) => p.test(value));
  return bad ? ["environment_not_accepted"] : [];
}
