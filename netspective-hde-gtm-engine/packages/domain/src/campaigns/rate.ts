// Send rate allowance (feature 009, research R-15). Pure: counts the attempts that may have sent (outcome
// `sent` or `ambiguous`) in the last second, the last hour and per recipient domain in the last hour, and
// says which queued messages may start now. Nothing is dropped: the rest wait.

export interface RateLimits {
  perSecond: number;
  perHour: number;
  perDomainPerHour: number;
}
export interface AttemptFact {
  startedAt: string;
  outcome: "sent" | "retryable" | "permanent" | "ambiguous";
  domain: string;
}

export function rateAllowance(
  now: Date,
  attempts: readonly AttemptFact[],
  limits: RateLimits,
  queued: readonly { id: string; domain: string }[],
): { start: string[]; waiting: string[] } {
  const t = now.getTime();
  const counted = attempts.filter((a) => a.outcome === "sent" || a.outcome === "ambiguous");
  const within = (ms: number) => counted.filter((a) => t - Date.parse(a.startedAt) < ms);
  const lastSecond = within(1000).length;
  const lastHour = within(3_600_000);
  let room = Math.max(0, Math.min(limits.perSecond - lastSecond, limits.perHour - lastHour.length));
  const perDomain = new Map<string, number>();
  for (const a of lastHour) perDomain.set(a.domain, (perDomain.get(a.domain) ?? 0) + 1);
  const start: string[] = [];
  const waiting: string[] = [];
  for (const q of queued) {
    const used = perDomain.get(q.domain) ?? 0;
    if (room > 0 && used < limits.perDomainPerHour) {
      start.push(q.id);
      room--;
      perDomain.set(q.domain, used + 1);
    } else {
      waiting.push(q.id);
    }
  }
  return { start, waiting };
}
