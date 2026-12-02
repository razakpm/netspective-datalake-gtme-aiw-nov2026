// The Offer 6 scoping-call target (feature 008, spec FR-027). Pure. Business days are Monday to Friday and
// no public holiday is counted in this version. The target and the "approaching" window are parameters:
// the five-day figure is a starting hypothesis.

const toUtc = (date: string): Date => {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
};
const toIso = (d: Date): string => d.toISOString().slice(0, 10);
const isBusinessDay = (d: Date): boolean => d.getUTCDay() !== 0 && d.getUTCDay() !== 6;

/** A weekend date moves forward to the Monday; a business day stays. */
export function rollForward(date: string): string {
  const d = toUtc(date);
  while (!isBusinessDay(d)) d.setUTCDate(d.getUTCDate() + 1);
  return toIso(d);
}

export function addBusinessDays(date: string, days: number): string {
  const d = toUtc(rollForward(date));
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (isBusinessDay(d)) left -= 1;
  }
  return toIso(d);
}

/** The business days after `from`, up to and including `to`. Zero when `to` is not after `from`. */
export function businessDaysBetween(from: string, to: string): number {
  const d = toUtc(from);
  const end = toUtc(to);
  let count = 0;
  while (d < end) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (isBusinessDay(d)) count += 1;
  }
  return count;
}

export const dueOn = (sessionDate: string, targetDays: number): string =>
  addBusinessDays(sessionDate, targetDays);

export interface ScopingStatus {
  dueOn: string;
  overdueBusinessDays: number;
  approaching: boolean;
}

export function scopingStatus(input: {
  sessionDate: string;
  today: string;
  cleared: boolean;
  targetDays: number;
  approachingDays: number;
}): ScopingStatus | null {
  if (input.cleared) return null;
  const due = dueOn(input.sessionDate, input.targetDays);
  const overdue = businessDaysBetween(due, input.today);
  const approaching =
    overdue === 0 &&
    input.today <= due &&
    businessDaysBetween(input.today, due) <= input.approachingDays;
  return { dueOn: due, overdueBusinessDays: overdue, approaching };
}
