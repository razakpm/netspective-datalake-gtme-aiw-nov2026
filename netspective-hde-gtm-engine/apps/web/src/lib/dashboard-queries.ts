import { inBusinessWeek, localDate } from "./business-week.js";
import { call } from "./catalogue-http.js";

// The reads behind the home dashboard tiles (feature 013, ui-contracts section 2). Each tile is one function over
// an existing read; the destination screen uses the same function, so a tile and its screen cannot disagree on
// the filter. A failing read rejects, and the tile shows its own error.

/** The business time zone for "this week" and overdue days (open question #62: a hypothesis until confirmed). */
export const BUSINESS_TIME_ZONE = "America/New_York";
/** Lists are read in full up to this many items; beyond it the tile shows "200+". */
export const CAP = 200;
/** How many of the most urgent items a tile lists. */
export const TOP = 3;

export type Get = <T>(path: string) => Promise<T>;
export const browserGet: Get = (path) => call("GET", path);

export interface TileItem {
  label: string;
  href: string;
}
export interface TileResult {
  count: number;
  items: TileItem[];
  capped: boolean;
}

/** The filter each tile counts, as values a destination screen can apply to its own list. */
export const TILE_FILTERS = {
  nba: { state: "open", sort: "urgency" },
  campaigns: { state: "awaiting_approval" },
  claimsStatus: "in_review",
  repliesFilter: "awaiting_approval",
  signals: { reviewStatus: "pending" },
  workshopsState: "booked",
} as const;

/** Shared filters, so a destination screen can start from the same list a tile counts. */
export const TILE_PATHS = {
  nba: "/next-best-actions?state=open&sort=urgency",
  campaigns: "/campaigns?state=awaiting_approval",
  claimsInReview: "/claims?status=in_review",
  claimsNeedsReview: "/claims?status=needs_review",
  replies: "/replies?filter=awaiting_approval",
  signals: "/signals?reviewStatus=pending",
  workshops: "/workshops?state=booked",
  offers: "/offers",
  scoping: "/scoping-calls/due",
  experiments: "/experiments",
} as const;

const unwrap = <T>(body: T[] | { items: T[] }): T[] => (Array.isArray(body) ? body : body.items);

function result<T>(all: T[], toItem: (row: T) => TileItem): TileResult {
  const capped = all.length >= CAP;
  const rows = capped ? all.slice(0, CAP) : all;
  return { count: rows.length, items: rows.slice(0, TOP).map(toItem), capped };
}

const words = (code: string): string => code.replaceAll("_", " ");

interface Action {
  id: string;
  accountName: string | null;
  action: string;
  reviewAt?: string;
}
export async function nba(get: Get = browserGet): Promise<TileResult> {
  const rows = unwrap(await get<{ items: Action[] }>(TILE_PATHS.nba));
  return result(rows, (a) => ({
    label: `${a.accountName ?? "Account"}: ${words(a.action)}`,
    href: "/next-best-actions",
  }));
}

export async function approvalsCampaigns(get: Get = browserGet): Promise<TileResult> {
  const rows = unwrap(await get<{ items: { id: string; name: string }[] }>(TILE_PATHS.campaigns));
  return result(rows, (c) => ({ label: c.name, href: `/campaigns/${c.id}` }));
}

export async function approvalsClaims(get: Get = browserGet): Promise<TileResult> {
  const [a, b] = await Promise.all([
    get<{ items: { id: string; text: string }[] }>(TILE_PATHS.claimsInReview),
    get<{ items: { id: string; text: string }[] }>(TILE_PATHS.claimsNeedsReview),
  ]);
  return result([...unwrap(a), ...unwrap(b)], (c) => ({
    label: c.text.slice(0, 80),
    href: "/claims",
  }));
}

export async function approvalsReplies(get: Get = browserGet): Promise<TileResult> {
  const rows = unwrap(
    await get<{ items: { id: string; accountName: string | null; preview: string | null }[] }>(
      TILE_PATHS.replies,
    ),
  );
  return result(rows, (r) => ({
    label: r.accountName ?? "Unmatched reply",
    href: `/replies/${r.id}`,
  }));
}

export async function approvalsSignals(get: Get = browserGet): Promise<TileResult> {
  const rows = unwrap(
    await get<{ items: { id: string; observation: string }[] }>(TILE_PATHS.signals),
  );
  return result(rows, (s) => ({ label: s.observation.slice(0, 80), href: "/signals" }));
}

export async function workshopsThisWeek(
  get: Get = browserGet,
  now = new Date(),
  timeZone = BUSINESS_TIME_ZONE,
): Promise<TileResult> {
  const rows = unwrap(
    await get<{
      items: { id: string; offerKey: string; accountName: string; scheduledAt: string | null }[];
    }>(TILE_PATHS.workshops),
  ).filter((w) => w.scheduledAt !== null && inBusinessWeek(w.scheduledAt, now, timeZone));
  return result(rows, (w) => ({
    label: `${w.accountName} (${w.offerKey}) ${localDate(new Date(w.scheduledAt as string), timeZone)}`,
    href: `/workshops/${w.id}`,
  }));
}

export async function capacity(get: Get = browserGet): Promise<TileResult> {
  type Offer = {
    id: string;
    key: string;
    name: string | null;
    capacity: { state: string; limit: number | null; used: number };
  };
  const rows = unwrap(await get<{ items: Offer[] }>(TILE_PATHS.offers));
  const all = rows.map((o) => {
    const name = o.name ?? o.key;
    const c = o.capacity;
    const label =
      c.state === "no_limit_set" || c.limit === null
        ? `${name}: limit not set`
        : `${name}: ${c.used} of ${c.limit} used${c.state === "exhausted" ? " (full)" : ""}`;
    return { label, href: "/offers" };
  });
  // Capacity lists every offer: the tile is a status board, so all of them show.
  return { count: all.length, items: all, capped: false };
}

export interface OverdueParts {
  scoping: boolean;
  actions: boolean;
}
export async function overdue(
  get: Get = browserGet,
  now = new Date(),
  timeZone = BUSINESS_TIME_ZONE,
  parts: OverdueParts = { scoping: true, actions: true },
): Promise<TileResult> {
  const today = localDate(now, timeZone);
  const items: TileItem[] = [];
  if (parts.scoping) {
    const due = await get<{
      items: { workshopId: string; accountName?: string; overdueBusinessDays: number }[];
      targetBusinessDays: number;
    }>(TILE_PATHS.scoping);
    for (const d of due.items.filter((x) => x.overdueBusinessDays > 0))
      items.push({
        label: `${d.accountName ?? "Account"}: ${d.overdueBusinessDays} business day${d.overdueBusinessDays === 1 ? "" : "s"} past the ${due.targetBusinessDays}-day scoping target`,
        href: "/qualifications",
      });
  }
  if (parts.actions) {
    const actions = unwrap(await get<{ items: Action[] }>(TILE_PATHS.nba));
    for (const a of actions.filter(
      (x) => x.reviewAt !== undefined && x.reviewAt.slice(0, 10) < today,
    ))
      items.push({
        label: `${a.accountName ?? "Account"}: ${words(a.action)} past its review date`,
        href: "/next-best-actions",
      });
  }
  const capped = items.length >= CAP;
  return { count: capped ? CAP : items.length, items: items.slice(0, TOP), capped };
}

export async function experimentStatus(get: Get = browserGet): Promise<TileResult> {
  const list = unwrap(
    await get<{ items: { id: string; key: string; name: string }[] }>(TILE_PATHS.experiments),
  );
  if (list.length === 0) return { count: 0, items: [], capped: false };
  // The Offer 1 validation first; otherwise the first experiment.
  const chosen = list.find((e) => /offer[-_ ]?1/i.test(`${e.key} ${e.name}`)) ?? list[0]!;
  const d = await get<{
    id: string;
    name: string;
    state: string;
    startedOn: string | null;
    endsOn: string | null;
    evaluation: { criteria: { key: string; state: string }[] };
  }>(`${TILE_PATHS.experiments}/${chosen.id}`);
  const window = d.startedOn ? `${d.startedOn} to ${d.endsOn ?? "open"}` : "not started";
  return {
    count: 1,
    capped: false,
    items: [
      { label: `${d.name}: ${d.state}, ${window}`, href: `/experiments/${d.id}` },
      ...d.evaluation.criteria.map((c) => ({
        label: `${words(c.key)}: ${words(c.state)}`,
        href: `/experiments/${d.id}`,
      })),
    ],
  };
}
