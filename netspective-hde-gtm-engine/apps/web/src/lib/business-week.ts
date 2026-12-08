// Business-week helpers for the home dashboard (feature 013, research R-08). Pure, no runtime import of the
// domain package; test/business-week.test.ts compares them with `localDateOf` and `businessDaysBetween`.

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** The calendar date (YYYY-MM-DD) of an instant in a time zone. */
export function localDate(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function utcOf(date: string): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
}

function format(d: Date): string {
  return d.toISOString().slice(0, 10);
}

const addDays = (date: string, n: number): string => {
  const d = utcOf(date);
  d.setUTCDate(d.getUTCDate() + n);
  return format(d);
};

/** Monday to Sunday of the week holding `now` in the business time zone. */
export function businessWeek(now: Date, timeZone: string): { start: string; end: string } {
  const today = localDate(now, timeZone);
  const day = utcOf(today).getUTCDay(); // 0 Sunday .. 6 Saturday
  const sinceMonday = (day + 6) % 7;
  const start = addDays(today, -sinceMonday);
  return { start, end: addDays(start, 6) };
}

/** True when the instant, or plain date, falls inside the business week of `now`. */
export function inBusinessWeek(value: string, now: Date, timeZone: string): boolean {
  const date = DATE_ONLY.test(value) ? value : localDate(new Date(value), timeZone);
  const { start, end } = businessWeek(now, timeZone);
  return date >= start && date <= end;
}

/** The business days after `dueOn`, up to and including `today` (zero when today is not after it). */
export function businessDaysOverdue(dueOn: string, today: string): number {
  const d = utcOf(dueOn);
  const end = utcOf(today);
  let count = 0;
  while (d < end) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) count += 1;
  }
  return count;
}
