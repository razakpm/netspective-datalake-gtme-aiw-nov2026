import { validateContact } from "./validate-contact.js";

// Contact import row validation (feature 002 US2, spec FR-011 to FR-015, task T090). Pure. A row needs a
// source and a permitted-use basis from the configured lists, a documented origin, a business email (or a
// name when there is no email) and an account reference. Reasons are codes only, never row content.

export interface RawContactRow {
  name?: string;
  title?: string;
  department?: string;
  business_email?: string;
  profile_url?: string;
  account?: string;
  source?: string;
  basis?: string;
  documented_origin?: string;
}

export interface ContactRowLists {
  sources: ReadonlySet<string>;
  bases: ReadonlySet<string>;
  personalDomains: ReadonlySet<string>;
}

export interface ValidContactRow {
  name: string | null;
  title: string | null;
  department: string | null;
  email: string | null;
  profileUrl: string | null;
  accountRef: string;
  source: string;
  basis: string;
  documentedOrigin: string;
}

export type ContactRowResult =
  { ok: true; value: ValidContactRow } | { ok: false; reasons: string[] };

const MAX_TEXT = 200;
const MAX_ORIGIN = 500;

const clean = (v: string | undefined): string | null => {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
};

export function validateContactRow(raw: RawContactRow, lists: ContactRowLists): ContactRowResult {
  const reasons: string[] = [];
  const name = clean(raw.name);
  const title = clean(raw.title);
  const department = clean(raw.department);
  const emailRaw = clean(raw.business_email);
  const profileUrl = clean(raw.profile_url);
  const accountRef = clean(raw.account);
  const source = clean(raw.source);
  const basis = clean(raw.basis);
  const documentedOrigin = clean(raw.documented_origin);

  if (source === null) reasons.push("missing_source");
  else if (!lists.sources.has(source)) reasons.push("source_not_listed");
  if (basis === null) reasons.push("missing_basis");
  else if (!lists.bases.has(basis)) reasons.push("basis_not_listed");
  if (documentedOrigin === null) reasons.push("missing_origin");
  else if (documentedOrigin.length > MAX_ORIGIN) reasons.push("origin_too_long");
  if (accountRef === null) reasons.push("missing_account");

  let email: string | null = null;
  if (emailRaw !== null) {
    const check = validateContact({ email: emailRaw, role: "" }, lists.personalDomains);
    if (check.ok) email = check.email;
    else reasons.push(check.code);
  } else if (name === null) {
    reasons.push("identity_required");
  }

  if (profileUrl !== null && !/^https:\/\/[^\s]+$/i.test(profileUrl))
    reasons.push("profile_url_not_https");
  for (const [field, value] of [
    ["name", name],
    ["title", title],
    ["department", department],
    ["profile_url", profileUrl],
  ] as const) {
    if (value !== null && value.length > MAX_TEXT) reasons.push(`${field}_too_long`);
  }

  if (reasons.length > 0) return { ok: false, reasons };
  return {
    ok: true,
    value: {
      name,
      title,
      department,
      email,
      profileUrl,
      accountRef: accountRef as string,
      source: source as string,
      basis: basis as string,
      documentedOrigin: documentedOrigin as string,
    },
  };
}
